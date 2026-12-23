"""Run against SQLite only. Multi-process checks live in rehearse_release.py."""
import asyncio
import json
import os
from threading import Event
import unittest
from unittest.mock import AsyncMock, patch

os.environ.setdefault("AUTH_ENCRYPTION_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
os.environ.setdefault("DATABASE_URL", "sqlite:////tmp/catppuccindock-tests.db")

from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import Base, engine
from app.main import app
from app.services import background_jobs, audit


class ReleaseControls(unittest.TestCase):
    def setUp(self):
        self.assertEqual(engine.dialect.name, "sqlite")
        Base.metadata.drop_all(engine)
        self.enterContext(patch.dict(os.environ, ADMIN_SETUP_CODE="private-setup"))
        self.client = self.enterContext(TestClient(app))
        self.client.headers["X-CatppuccinDock"] = "1"

    def test_readiness_is_independent_of_liveness(self):
        with patch("app.main.check_database", side_effect=SQLAlchemyError("private")):
            self.assertEqual(self.client.get("/api/live").json(), {"status": "ok"})
            result = self.client.get("/api/health")
            self.assertEqual(result.status_code, 503)
            self.assertNotIn("private", result.text)

    def test_stalled_storage_returns_503_without_piling_up_probes(self):
        release = Event()
        with patch("app.main.READINESS_SECONDS", 0.1), patch(
            "app.main.storage.check", side_effect=lambda **kwargs: release.wait(5)
        ) as probe:
            try:
                for _ in range(2):
                    response = self.client.get("/api/health")
                    self.assertEqual(response.status_code, 503)
                    self.assertRegex(response.headers["X-Request-ID"], "^[a-f0-9]{32}$")
                    self.assertEqual(self.client.get("/api/live").status_code, 200)
                probe.assert_called_once_with(probe=True)
            finally:
                release.set()
        self.assertEqual(self.client.get("/api/health").status_code, 200)

    def test_privilege_boundaries_and_minimal_audit_fields(self):
        owner = dict(username="private-owner", password="private-password")
        member = dict(owner, username="private-member")
        with self.assertLogs(audit.logger, "INFO") as logs:
            setup = self.client.post("/api/auth/setup", json=dict(owner, setup_code="private-setup"))
            self.assertEqual(setup.status_code, 200)
            created = self.client.post("/api/admin/users", json=member)
            self.assertIn(created.status_code, (200, 201))
            self.assertEqual(self.client.post("/api/auth/login", json=member).status_code, 200)
            self.client.headers["X-Request-ID"] = "private-injected"
            for endpoint in ("users", "sso", "settings", "groups", "me"):
                response = self.client.get(f"/api/admin/{endpoint}?x=private-value")
                self.assertEqual(response.status_code, 403)
            result = self.client.put("/api/admin/users/1", json=dict(owner, active=False))
            self.assertEqual(result.status_code, 403)
            self.assertRegex(result.headers["X-Request-ID"], "^[a-f0-9]{32}$")
        records = [json.loads(r.getMessage()[6:]) for r in logs.records if r.getMessage().startswith("audit ")]
        self.assertNotIn("private", str(records))
        self.assertEqual(records[0]["actor"], 1)
        self.assertEqual(records[-1], {
            "actor": created.json()["id"], "user_id": 1, "route": "/api/admin/users/{user_id}",
            "status": 403, "method": "PUT", "request_id": result.headers["X-Request-ID"],
        })


class JobElection(unittest.IsolatedAsyncioTestCase):
    async def test_standby_waits_and_connection_loss_stops_scheduler(self):
        connection = AsyncMock()
        cursor = connection.execute.return_value
        cursor.fetchone.side_effect = [(False,), (True,)]
        started = asyncio.Event()
        stopped = asyncio.Event()

        async def execute(query, *args):
            if query == "SELECT 1":
                await started.wait()
                raise ConnectionError
            self.assertFalse(started.is_set())
            return cursor

        async def scheduler():
            started.set()
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

        connection.execute.side_effect = execute
        with patch.object(background_jobs, "ELECTION_INTERVAL", 0), patch.object(
            background_jobs, "run_jobs", scheduler
        ), self.assertRaises(ConnectionError):
            await asyncio.wait_for(background_jobs.supervise(connection), 2)
        self.assertTrue(stopped.is_set())
        self.assertEqual(cursor.fetchone.await_count, 2)
