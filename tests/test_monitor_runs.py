"""Bounded monitor API retrieval; no network requests."""
import importlib.util
import json
import os
import re
import tempfile
import textwrap
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('monitor', ROOT / 'scripts/fetch-monitor-runs.py')
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)
NOW = datetime(2026, 9, 21, 12, tzinfo=timezone.utc)


class MonitorTests(unittest.TestCase):
    def test_server_window_and_complete_pagination(self):
        calls = []
        def request(repo, window, page):
            calls.append((repo, window, page))
            return {'total_count': 101, 'workflow_runs': [{'id': n} for n in (range(100) if page == 1 else [100])]}
        result = monitor.fetch_runs('owner/repo', 7, request, NOW)
        self.assertEqual(len(result), 101)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0][1], '2026-09-14T12:00:00Z..2026-09-21T12:00:00Z')

    def test_busy_window_is_split_without_overlapping_seconds(self):
        calls = []
        def request(repo, window, page):
            calls.append(window)
            if len(calls) == 1:
                return {'total_count': 1001, 'workflow_runs': []}
            return {'total_count': 1, 'workflow_runs': [{'id': len(calls)}]}
        result = monitor.fetch_runs('owner/repo', 1, request, NOW)
        self.assertEqual(len(result), 2)
        self.assertEqual(calls[1], '2026-09-20T12:00:00Z..2026-09-21T00:00:00Z')
        self.assertEqual(calls[2], '2026-09-21T00:00:01Z..2026-09-21T12:00:00Z')

    def test_budget_exhaustion_fails_without_returning_partial_data(self):
        calls = []
        def request(*args):
            calls.append(args)
            return {'total_count': 1001, 'workflow_runs': []}
        with patch.object(monitor, 'MAX_REQUESTS', 3):
            with self.assertRaisesRegex(ValueError, 'budget exhausted'):
                monitor.fetch_runs('owner/repo', 30, request, NOW)
        self.assertEqual(len(calls), 3)

    def test_maximum_complete_window_uses_ten_requests(self):
        calls = []
        def request(repo, window, page):
            calls.append(page)
            return {'total_count': 1000, 'workflow_runs': [{'id': n} for n in range((page - 1) * 100, page * 100)]}
        self.assertEqual(len(monitor.fetch_runs('owner/repo', 30, request, NOW)), 1000)
        self.assertEqual(len(calls), 10)

    def test_empty_and_inconsistent_data_fail(self):
        for data in [{'total_count': 0, 'workflow_runs': []}, {'total_count': 2, 'workflow_runs': [{'id': 1}]}]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                monitor.fetch_runs('owner/repo', 1, lambda *args: data, NOW)

    def test_rate_limit_is_not_retried(self):
        with patch.object(monitor.subprocess, 'run', return_value=subprocess.CompletedProcess([], 1, '', 'API rate limit exceeded')) as run:
            with self.assertRaisesRegex(RuntimeError, 'no automatic retry'):
                monitor.fetch_runs('owner/repo', 1, monitor.request, NOW)
            self.assertEqual(run.call_count, 1)

    def test_gh_request_uses_get_filter_and_no_automatic_pagination(self):
        with patch.object(monitor.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, json.dumps({'total_count': 1, 'workflow_runs': [{'id': 1}]}), '')) as run:
            monitor.fetch_runs('owner/repo', 1, monitor.request, NOW)
            args = run.call_args.args[0]
            self.assertIn('GET', args)
            self.assertIn('created=2026-09-20T12:00:00Z..2026-09-21T12:00:00Z', args)
            self.assertIn('per_page=100', args)
            self.assertNotIn('--paginate', args)



class FixedMonitoringModeTests(unittest.TestCase):
    WORKFLOW = ROOT / '.github/workflows/workflow-health-monitor.yml'
    QUICK = ROOT / '.github/workflows/workflow-health-monitor-quick.yml'

    def setUp(self):
        self.workflow = self.WORKFLOW.read_text(encoding='utf-8')
        self.quick = self.QUICK.read_text(encoding='utf-8')

    @staticmethod
    def step_script(workflow, marker):
        step = workflow.split(marker, 1)[1].split('      - name:', 1)[0]
        return textwrap.dedent(step.split('        run: |\n', 1)[1])

    def test_modes_are_fixed_and_preserve_existing_scheduled_and_pr_wiring(self):
        # No YAML parser dependency is required on the monitor's test runner.
        for workflow in (self.workflow, self.quick):
            dispatch = re.search(r'^  workflow_dispatch:\s*$',
                                 workflow, re.MULTILINE)
            self.assertIsNotNone(dispatch)
            after = workflow[dispatch.end():].lstrip('\n')
            self.assertFalse(after.startswith('    inputs:'))
            self.assertNotRegex(workflow, r'(?m)^\s+[a-z-]+:\s*write\s*$')
        self.assertIn("    - cron: '0 */6 * * *'", self.workflow)
        self.assertIn("      - '.github/workflows/workflow-health-monitor-quick.yml'", self.workflow)
        self.assertIn("      - 'scripts/fetch-monitor-runs.py'", self.workflow)
        self.assertIn("      - 'tests/test_monitor_runs.py'", self.workflow)
        self.assertIn('  test-monitor-fetch:', self.workflow)
        self.assertIn("    needs: test-monitor-fetch\n    if: github.event_name != 'pull_request'", self.workflow)
        self.assertIn("workflow-health-monitor-${{ github.event_name == 'pull_request' && github.event.pull_request.number || 'scans' }}", self.workflow)
        self.assertRegex(self.workflow, r'(?s)workflow_call:\n    inputs:\n      quick:\n.*?type: boolean\n        default: false')
        self.assertIn('    uses: ./.github/workflows/workflow-health-monitor.yml\n    with:\n      quick: true', self.quick)
        self.assertIn("    if: github.event_name == 'workflow_dispatch' && inputs.quick != true", self.workflow)
        self.assertIn("--days 7 --output workflow_runs.json", self.workflow)
        self.assertIn("--days 30 --output historical_runs.json", self.workflow)
        self.assertNotRegex(self.workflow, r'github\.event\.inputs|ALERT_THRESHOLD|MONITORING_SCOPE')
        self.assertEqual(self.workflow.count('inputs.quick'), 1)
        self.assertRegex(self.workflow, r'(?m)^  HEALTH_THRESHOLD_CRITICAL: 60$')
        self.assertRegex(self.workflow, r'(?m)^  HEALTH_THRESHOLD_WARNING: 75$')
        self.assertRegex(self.workflow, r'(?m)^  HEALTH_THRESHOLD_GOOD: 85$')
        self.assertEqual(self.workflow.count('uses: actions/checkout@'), self.workflow.count('persist-credentials: false'))

    def test_actual_classifier_uses_fixed_thresholds_and_ignores_retired_input(self):
        script = self.step_script(self.workflow, '        id: alerts')
        for name, value in (('HEALTH_THRESHOLD_CRITICAL', 60), ('HEALTH_THRESHOLD_WARNING', 75),
                            ('HEALTH_THRESHOLD_GOOD', 85)):
            script = script.replace('${{ env.' + name + ' }}', str(value))
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            # Stub only the numeric comparisons used by bc; disallow all
            # other input. Test real shell classification without host bc.
            calculator = root / 'bc'
            calculator.write_text(
                '#!/usr/bin/env python3\n'
                'from decimal import Decimal\n'
                'import re, sys\n'
                'm = re.fullmatch(r"\\s*(\\d+(?:\\.\\d+)?)\\s*([<>])\\s*(\\d+(?:\\.\\d+)?)\\s*", sys.stdin.read())\n'
                'assert m\n'
                'a, b = Decimal(m[1]), Decimal(m[3])\n'
                'print(int(a > b if m[2] == ">" else a < b))\n',
                encoding='utf-8')
            calculator.chmod(0o755)
            output = root / 'output'
            summary = root / 'summary'
            for score, level in [('0','critical'), ('59.9999','critical'), ('60','warning'),
                                 ('74.9999','warning'), ('75','notice'), ('84.9999','notice'),
                                 ('85','info'), ('100','info')]:
                with self.subTest(score=score):
                    output.write_text('')
                    env = {**os.environ, 'PATH': str(root) + os.pathsep + os.environ['PATH'],
                           'HEALTH_SCORE': score, 'ALERT_THRESHOLD': 'retired-invalid-value',
                           'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}
                    result = subprocess.run(['bash','-eu','-c',script], cwd=root, env=env,
                                            capture_output=True,text=True, timeout=10)
                    self.assertEqual(result.returncode,0,result.stderr)
                    self.assertIn('alert_level=' + level,output.read_text().splitlines())
            for score in ['-1','101','bad','1; echo unexpected']:
                output.write_text('')
                result = subprocess.run(['bash','-eu','-c',script],cwd=root,
                    env={**env,'HEALTH_SCORE':score},capture_output=True,text=True,timeout=10)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(output.read_text(),'')
                self.assertIn('Invalid health score',result.stderr)

    def test_actual_health_report_contains_all_categories_and_accurate_fixed_scope(self):
        script = self.step_script(self.workflow, '      - name: 📋 Generate Health Report')
        script = (script.replace('${{ github.repository }}','fixture/repo')
                  .replace('${{ steps.alerts.outputs.alert_level }}','warning')
                  .replace('${{ steps.alerts.outputs.alert_message }}','fixture alert'))
        category = {'score':70,'success_rate':70,'avg_duration':2,'failure_penalty':3,'duration_penalty':1}
        status = {'overall_health':70,'status':'warning','status_emoji':'⚠️',
                  'category_details':{name:category for name in ['security','performance','other']}}
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            reports = []
            for old_scope in ['comprehensive','security-workflows','performance-only','critical-only']:
                result = subprocess.run(['bash','-eu','-c',script],cwd=root,
                    env={**os.environ,'STATUS_SUMMARY':json.dumps(status),'MONITORING_SCOPE':old_scope},
                    capture_output=True,text=True,timeout=10)
                self.assertEqual(result.returncode,0,result.stderr)
                report = (root / 'health-report.md').read_text()
                self.assertIn('**Monitoring Scope:** Comprehensive (all workflow categories)',report)
                for name in status['category_details']:
                    self.assertIn('| ' + name.title() + ' |',report)
                reports.append(re.sub(r'(?m)^\*\*Generated:\*\* .*$', 'DATE', report))
            self.assertEqual(len(set(reports)),1)


if __name__ == '__main__':
    unittest.main()

