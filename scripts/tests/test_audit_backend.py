from unittest import TestCase
from unittest.mock import patch
import subprocess

from scripts.audit_backend import ADVISORY, check


def report(name="pillow", version="13.0.0", advisory=ADVISORY, fixes=()):
    return {"dependencies": [{"name": name, "version": version,
                               "vulns": [{"id": advisory, "fix_versions": list(fixes)}]}]}


class DependencyAuditTests(TestCase):
    @patch("scripts.audit_backend.subprocess.run")
    def test_backport_requires_successful_patch_verification(self, run):
        self.assertEqual(check(report(), 1), 0)
        self.assertIn("--verify-pillow-source", run.call_args.args[0])
        self.assertTrue(run.call_args.kwargs["check"])
        run.side_effect = subprocess.CalledProcessError(1, "patch")
        with self.assertRaises(subprocess.CalledProcessError):
            check(report(), 1)

    @patch("scripts.audit_backend.subprocess.run")
    def test_fails_on_any_new_finding_or_available_fix(self, run):
        multiple = report()
        multiple["dependencies"].extend(report(advisory="different")["dependencies"])
        for data in (multiple, report(name="other"), report(version="13.1.0"),
                     report(advisory="other"), report(fixes=["13.0.1"])):
            self.assertEqual(check(data, 1), 1)
        run.assert_not_called()

    def test_reject_failed_or_missing_results(self):
        clean = {"dependencies": [{"name": "pillow", "version": "13.0.0", "vulns": []}]}
        self.assertEqual(check(clean, 0), 0)
        for data, status in [(clean, 1), (report(), 2), (report(), 0), ({"dependencies": []}, 0)]:
            with self.assertRaises(ValueError):
                check(data, status)
