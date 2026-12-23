"""No container or real credential is required for recovery command safety tests."""
import unittest
from unittest.mock import patch

from scripts.rehearse_site import Site, rehearse


class SiteTests(unittest.TestCase):
    def test_target_selects_explicit_context_and_isolated_compose(self):
        with patch.dict("os.environ", DOCKER_HOST="tcp://invalid", DOCKER_CONTEXT="other"):
            target = Site(18902, "recovery")
        self.assertEqual(target.compose[:4], ["docker", "--context", "recovery", "compose"])
        self.assertNotIn("DOCKER_HOST", target.env)
        self.assertNotIn("DOCKER_CONTEXT", target.env)
        self.assertIn("/dev/null", target.compose)
        self.assertNotIn("deploy/compose/compose.recovery.yml", target.compose)
        self.assertNotIn("deploy/compose/compose.replicas.yml", target.compose)
        self.assertIn("deploy/compose/compose.e2e.yml", target.compose)
        with self.assertRaises(ValueError):
            Site(18902, "--bad")
        with self.assertRaises(ValueError):
            rehearse(18901, 18901, None)

    def test_secondary_engine_cannot_be_same_engine_alias(self):
        with patch.object(Site, "engine_id", return_value=b"same"), patch.object(Site, "up") as up:
            with self.assertRaisesRegex(RuntimeError, "different Docker engine"):
                rehearse(18901, 18902, "recovery")
            up.assert_not_called()

    def test_partial_start_is_cleaned_up(self):
        with patch.object(Site, "engine_id", return_value=b"engine"), \
                patch.object(Site, "up", side_effect=RuntimeError("start failed")), \
                patch.object(Site, "cleanup") as cleanup:
            with self.assertRaisesRegex(RuntimeError, "start failed"):
                rehearse(18901, 18902, None)
            cleanup.assert_called_once()

    def test_report_does_not_receive_credentials(self):
        with patch.object(Site, "command", return_value=b"verified") as command:
            result = Site(18901).client({"password": "fixture"})
        self.assertEqual(result, b"verified")
        self.assertNotIn("fixture", repr(command.call_args.args))
        self.assertIn(b"fixture", command.call_args.kwargs["data"])
