import os
from pathlib import Path
import unittest
from unittest.mock import patch

from scripts.run_e2e import ISOLATED, ROOT, SUITES, StackFailure, exclusive_stack, run, suite_files


class BrowserSuites(unittest.TestCase):
    def test_all_files_are_selected_once(self):
        selected = [name for suite in (*ISOLATED, 'remaining') for name in suite_files(suite)]
        expected = sorted(file.name for file in (ROOT/'frontend/e2e').glob('*.spec.js'))
        self.assertEqual(sorted(selected), expected)
        self.assertEqual(suite_files('all'), [])

    def test_local_run_isolates_suites_and_propagates_earlier_failures(self):
        calls = []

        def check(args, suite, files):
            calls.append((suite, args.reuse_images))
            self.assertEqual(files, suite_files(suite))
            return int(suite == 'dock')

        with patch('scripts.run_e2e.run_suite', side_effect=check):
            self.assertEqual(run([]), 1)
            self.assertEqual(calls, [(suite, i > 0) for i, suite in enumerate(SUITES)])
            calls.clear()
            self.assertEqual(run(['--suite', 'enterprise', '--reuse-images']), 0)
            self.assertEqual(calls, [('enterprise', True)])

    def test_infrastructure_failure_stops_before_creating_another_project(self):
        with patch('scripts.run_e2e.run_suite', side_effect=StackFailure('engine unavailable')) as suite:
            self.assertEqual(run([]), 1)
            suite.assert_called_once()

    def test_stack_lock_released_on_interruption(self):
        with patch('scripts.run_e2e.os.close', wraps=os.close) as close:
            with self.assertRaises(KeyboardInterrupt), exclusive_stack():
                raise KeyboardInterrupt()
            close.assert_called_once()

    def test_workflow_covers_all_suites_without_uploading_auth_traces(self):
        source = Path(ROOT/'.github/workflows/browser-tests.yml').read_text()
        self.assertIn('suite: ['+', '.join((*ISOLATED, 'remaining'))+']', source)
        self.assertIn('path: frontend/test-results/${{ matrix.suite }}/stack-status.txt', source)
        self.assertNotIn('path: frontend/test-results/\n', source)
