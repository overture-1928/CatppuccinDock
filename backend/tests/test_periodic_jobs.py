import asyncio
from collections import Counter
from threading import Event
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from app.modules.registry import registry
from app.services import background_jobs as jobs


class RouteTests(TestCase):
    def test_hub_endpoint_uniqueness(self):
        counts = Counter(
            (route.path, method)
            for module in registry.active()
            for router in module.routers
            for route in router.routes
            if getattr(route, "path", "").startswith("/api/hub/")
            for method in route.methods
        )
        self.assertEqual([k for k, n in counts.items() if n > 1], [])


class WorkerTests(IsolatedAsyncioTestCase):
    def test_elapsed_and_late(self):
        state = jobs.State(10)
        self.assertTrue(state.view("job", 100)["late"])
        state.running = True
        self.assertFalse(state.view("job", 110)["late"])
        self.assertTrue(state.view("job", 130)["late"])

    async def test_slow_job_does_not_block_or_overlap_and_recovery_clears_failures(
        self,
    ):
        started = Event()
        release = Event()
        calls = []
        slow_calls = []
        slow = jobs.State(0)
        fast = jobs.State(0)

        def waiting():
            slow_calls.append(1)
            started.set()
            release.wait(5)

        def retry():
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("private address")

        with patch.object(jobs.logger, "warning") as warning:
            tasks = [
                asyncio.create_task(jobs.periodic(func, state, 0.01))
                for func, state in [(waiting, slow), (retry, fast)]
            ]
            try:
                async with asyncio.timeout(4):
                    while not started.is_set() or fast.runs < 2:
                        await asyncio.sleep(0.01)
                self.assertEqual(len(slow_calls), 1)
                self.assertEqual(fast.failures, 0)
                self.assertEqual(warning.call_count, 1)
                self.assertNotIn("private", str(warning.call_args))
                self.assertTrue(slow.running)
            finally:
                release.set()
                for t in tasks:
                    t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
