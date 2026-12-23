import json
import os
import unittest
from unittest.mock import patch

from scripts.rehearse_release import Rehearsal, stats
from scripts.run_e2e import stack_config


class ReleaseRehearsalTests(unittest.TestCase):
    def test_no_production_target_or_credentials(self):
        with patch.dict(os.environ, POSTGRES_PASSWORD="sentinel", S3_ENDPOINT_URL="https://invalid"):
            project, env, compose = stack_config(19012)
        self.assertTrue(project.startswith("catppuccindock-e2e-"))
        self.assertIn("/dev/null", compose)
        self.assertIn(project, compose)
        self.assertNotEqual(env["POSTGRES_PASSWORD"], "sentinel")
        self.assertEqual(env["S3_ENDPOINT_URL"], "http://garage:3900")
        self.assertEqual(env["PORTAL_PORT"], "127.0.0.1:19012")
        for bad in (80, 8090, 65536):
            with self.assertRaises(ValueError):
                stack_config(bad)

    def test_percentiles_keep_failures_visible(self):
        result = stats([(True, n) for n in range(1, 101)] + [(False, 2000)], 2)
        self.assertEqual((result["p95_ms"], result["p99_ms"]), (95, 99))
        self.assertEqual((result["requests"], result["failures"]), (101, 1))
        self.assertEqual(result["success_per_second"], 50)
        self.assertIsNone(stats([(False, 30)], 1)["p95_ms"])

    def test_dual_stack_and_container_scope(self):
        rehearsal = Rehearsal(19012)
        containers = [{
            "Id": char * 64,
            "Config": {"Labels": {"com.docker.compose.project": rehearsal.project,
                                   "com.docker.compose.service": "backend"}},
            "NetworkSettings": {"Networks": {"data": {
                "IPAddress": "10.0.0."+str(n), "GlobalIPv6Address": "fd00::"+str(n)
            }}}
        } for n, char in enumerate("ab", 1)]
        ids = " ".join(item["Id"] for item in containers).encode()
        with patch.object(rehearsal, "command", side_effect=[ids, json.dumps(containers)]):
            replicas = rehearsal.replicas()
            self.assertEqual(replicas["10.0.0.1"], replicas["fd00::1"])
        containers[1]["Config"]["Labels"]["com.docker.compose.project"] = "other"
        with patch.object(rehearsal, "command", side_effect=[ids, json.dumps(containers)]):
            with self.assertRaisesRegex(RuntimeError, "unrelated"):
                rehearsal.replicas()

    def test_cleanup_only_uses_generated_project_on_failure(self):
        rehearsal = Rehearsal(19012)
        with patch.object(rehearsal, "command") as command, \
                patch.object(rehearsal, "seed", side_effect=RuntimeError("fixture")):
            with self.assertRaisesRegex(RuntimeError, "fixture"):
                rehearsal.execute(1, 5)
        self.assertEqual(command.call_args.args, (
            *rehearsal.compose, "down", "--volumes", "--remove-orphans"
        ))
