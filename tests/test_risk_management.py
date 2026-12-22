"""Run risk workflow boundaries with isolated mock GitHub and Git processes."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / '.github' / 'workflows'


def workflow(name):
    return yaml.safe_load((WORKFLOWS / (name + '.yml')).read_text())


def step(job, name):
    return next(s for s in job['steps'] if s.get('name') == name)


def render(script, values):
    def replace(match):
        return str(values[match.group(1).split('.')[-1]])
    return re.sub(r'\$\{\{\s*([^}]+?)\s*\}\}', replace, script)


def run(script, root, env):
    return subprocess.run(['bash', '-e', '-o', 'pipefail', '-c', script],
                          cwd=root, env=env, capture_output=True, text=True)


class RiskWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.main = workflow('risk-management')
        self.engine = workflow('risk-management-assessment')
        self.report = workflow('risk-management-report')
        self.register = workflow('risk-management-register')
        self.assessment = self.engine['jobs']['assessment']
        self.escalation = self.engine['jobs']['escalation']
        self.proposal = self.main['jobs']['risk-management']
        self.values = {'CRITICAL_RISK_THRESHOLD': 20, 'HIGH_RISK_THRESHOLD': 15,
                       'total_risk_score': 50, 'risk_level': 'CRITICAL',
                       'critical_risks': 1, 'high_risks': 1, 'blockers': 1,
                       'critical_score': 25, 'high_score': 15, 'blocker_score': 10}

    def test_fixed_events_and_permissions(self):
        trigger = self.main[True]
        self.assertEqual(trigger['issues']['types'], ['opened', 'edited', 'labeled'])
        self.assertEqual(trigger['schedule'], [{'cron': '0 10 * * 2,5'}])
        self.assertIsNone(trigger['workflow_dispatch'])
        self.assertEqual(trigger['workflow_call']['inputs']['update_register'],
                         {'type': 'boolean', 'default': False})
        self.assertIsNone(self.report[True]['workflow_dispatch'])
        self.assertIsNone(self.register[True]['workflow_dispatch'])
        self.assertEqual(set(self.engine[True]), {'workflow_call'})
        self.assertEqual(self.assessment['permissions'], {'issues': 'read'})
        self.assertEqual(self.escalation['permissions'], {'issues': 'write'})
        self.assertEqual(self.escalation['needs'], 'assessment')
        self.assertEqual(self.escalation['if'], "needs.assessment.outputs.risk_level == 'CRITICAL'")
        self.assertEqual(self.engine['env']['GH_REPO'], '${{ github.repository }}')
        self.assertNotIn('STATUS_REPORT_PR_TOKEN', json.dumps(self.engine))
        self.assertNotIn('actions/checkout', json.dumps(self.engine))
        for caller in (self.main, self.report):
            self.assertEqual(caller['jobs']['assessment']['uses'],
                             './.github/workflows/risk-management-assessment.yml')
            self.assertEqual(caller['jobs']['assessment']['permissions'], {'issues': 'write'})
        self.assertEqual(self.report['jobs']['report']['needs'], 'assessment')
        self.assertEqual(self.report['jobs']['report']['permissions'], {})
        self.assertNotIn('STATUS_REPORT_PR_TOKEN', json.dumps(self.report))
        self.assertNotIn('pull-requests', json.dumps(self.report))
        self.assertEqual(self.proposal['needs'], 'assessment')
        self.assertEqual(self.proposal['permissions'],
                         {'contents': 'write', 'issues': 'read', 'pull-requests': 'write'})
        self.assertEqual(self.proposal['if'], "github.event_name == 'schedule' || inputs.update_register")
        self.assertEqual(self.register['jobs']['register']['with'], {'update_register': True})
        self.assertEqual(self.register['jobs']['register']['uses'], './.github/workflows/risk-management.yml')
        self.assertIn('STATUS_REPORT_PR_TOKEN', self.register['jobs']['register']['secrets'])
        self.assertEqual(step(self.proposal, '📊 Generate Risk Metrics')['if'],
                         "github.event_name == 'schedule'")
        self.assertEqual(step(self.report['jobs']['report'], 'Upload risk metrics')['with']['if-no-files-found'], 'error')
        for name in ('risk-management.yml', 'risk-management-assessment.yml', 'risk-management-report.yml',
                     'risk-management-register.yml'):
            for event in ('push', 'pull_request'):
                self.assertIn('.github/workflows/' + name, workflow('lint-templates')[True][event]['paths'])
                self.assertIn('tests/test_risk_management.py', workflow('lint-templates')[True][event]['paths'])

    def test_proposal_condition_matrix(self):
        # Evaluate the actual workflow expression with the shared JS/GitHub subset.
        expression = self.proposal['if']
        cases = [('issues', False, False), ('workflow_dispatch', False, False),
                 ('schedule', False, True), ('workflow_dispatch', True, True)]
        for event, update, expected in cases:
            output = subprocess.check_output(['node', '-e',
                'const [e,u,x]=JSON.parse(process.argv[1]);'
                'console.log(Boolean(require("node:vm").runInNewContext(x,{github:{event_name:e},inputs:{update_register:u}})));',
                json.dumps([event, update, expression])], text=True)
            self.assertEqual(output.strip(), str(expected).lower())

    def fixture(self, root, *, issue_labels=(), fail_list=False):
        bindir = root / 'bin'
        bindir.mkdir()
        gh = bindir / 'gh'
        gh.write_text(f'#!{sys.executable}\n' + r'''import json, os, sys
from pathlib import Path
args = sys.argv[1:]
with Path("gh-calls.jsonl").open("a") as log:
    log.write(json.dumps(args) + "\n")
assert os.environ.get("GH_REPO") == "example.invalid/repository"
if args[:2] == ["issue", "list"]:
    assert args[args.index("--label") + 1] == "risk,blocker,critical"
    if os.environ["MOCK_FAIL_LIST"] == "1":
        sys.exit(7)
    fields = args[args.index("--json") + 1]
    if fields == "labels":
        print(os.environ["MOCK_ISSUES"])
    else:
        assert fields == "number,title"
        assert args[args.index("--jq") + 1] == '.[] | "- #\(.number): \(.title)"'
        print("- #8: $(touch injected) \"quoted\"")
elif args[:2] == ["issue", "create"]:
    Path("mock-created.txt").write_text(args[args.index("--body") + 1])
else:
    raise AssertionError(args)
''')
        gh.chmod(0o755)
        return {**os.environ, 'PATH': str(bindir) + os.pathsep + os.environ['PATH'],
                'GH_REPO': 'example.invalid/repository', 'GH_TOKEN': 'mock-token',
                'GITHUB_OUTPUT': str(root / 'output'), 'MOCK_FAIL_LIST': str(int(fail_list)),
                'MOCK_ISSUES': json.dumps([{'labels': [{'name': label} for label in labels]}
                                           for labels in issue_labels])}

    def test_actual_risk_assessment_and_scoring(self):
        analysis = step(self.assessment, '🔍 Identify Risk Issues')['run']
        score = step(self.assessment, '📊 Calculate Risk Scores')['run']
        for issues, expected in [((), (0, 'MEDIUM')), ((('high-risk',),), (15, 'HIGH')),
                                 ((('critical',),), (25, 'CRITICAL')),
                                 ((('blocker',), ('blocker',)), (20, 'CRITICAL'))]:
            with self.subTest(issues=issues), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                env = self.fixture(root, issue_labels=issues)
                result = run(analysis, root, env)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                counts = dict(line.split('=', 1) for line in (root / 'output').read_text().splitlines())
                self.assertEqual(set(counts), {'high_risks', 'critical_risks', 'blockers'})
                result = run(render(score, {**self.values, **counts}), root, env)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                scores = dict(line.split('=', 1) for line in (root / 'output').read_text().splitlines())
                self.assertEqual((int(scores['total_risk_score']), scores['risk_level']), expected)
                self.assertFalse((root / 'mock-created.txt').exists())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            env = self.fixture(root, fail_list=True)
            result = run(analysis, root, env)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse((root / 'output').exists())
        self.assertEqual(step(self.assessment, '🔔 Risk Summary')['if'], 'success()')
        self.assertEqual(step(self.assessment, 'Report assessment failure')['if'], 'failure()')

    def test_escalation_has_valid_list_and_never_creates_on_list_failure(self):
        command = render(step(self.escalation, '🚨 Create Risk Escalation Issue')['run'], self.values)
        for fail_list in (False, True):
            with self.subTest(fail_list=fail_list), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                env = self.fixture(root, fail_list=fail_list)
                result = run(command, root, env)
                calls = [json.loads(line) for line in (root / 'gh-calls.jsonl').read_text().splitlines()]
                self.assertEqual(calls[0][:2], ['issue', 'list'])
                if fail_list:
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(len(calls), 1)
                    self.assertFalse((root / 'mock-created.txt').exists())
                else:
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertEqual(calls[1][:2], ['issue', 'create'])
                    self.assertIn('$(touch injected) "quoted"', (root / 'mock-created.txt').read_text())
                    self.assertFalse((root / 'injected').exists())

    def test_metrics_manual_and_scheduled_are_same_actual_json(self):
        scheduled = step(self.proposal, '📊 Generate Risk Metrics')['run']
        manual = step(self.report['jobs']['report'], '📊 Generate Risk Metrics')['run']
        self.assertEqual(scheduled, manual)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            result = run(render(manual, self.values), root, os.environ)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            files = list((root / 'metrics/risk-data').glob('risk-metrics-*.json'))
            self.assertEqual(len(files), 1)
            data = json.loads(files[0].read_text())
            self.assertEqual(data['total_risk_score'], 50)
            self.assertEqual(data['risk_level'], 'CRITICAL')
            self.assertEqual(data['risk_breakdown'], {'critical_risks': 1, 'high_risks': 1, 'blockers': 1})
            self.assertEqual(data['thresholds'], {'critical_threshold': 20, 'high_threshold': 15})

    def test_reviewable_branch_push_with_mock_git_only(self):
        commit = next(s for s in self.proposal['steps'] if s.get('id') == 'commit')
        self.assertEqual(commit['env']['RISK_REPORT_BRANCH'], 'risk-report-${{ github.run_id }}')
        command = render(commit['run'], self.values)
        for changed in (False, True):
            with self.subTest(changed=changed), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                bindir = root / 'bin'
                bindir.mkdir()
                git = bindir / 'git'
                git.write_text(f'#!{sys.executable}\n'
                    'import json, os, sys\nfrom pathlib import Path\n'
                    'with Path("git-calls.jsonl").open("a") as f: f.write(json.dumps(sys.argv[1:])+"\\n")\n'
                    'if sys.argv[1]=="diff": sys.exit(int(os.environ["MOCK_CHANGED"]))\n')
                git.chmod(0o755)
                env = {**os.environ, 'PATH': str(bindir) + os.pathsep + os.environ['PATH'],
                       'RISK_REPORT_BRANCH': 'risk-report-123', 'MOCK_CHANGED': str(int(changed)),
                       'GITHUB_OUTPUT': str(root / 'output')}
                result = run(command, root, env)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                pushes = [call for call in map(json.loads, (root / 'git-calls.jsonl').read_text().splitlines())
                          if call[0] == 'push']
                self.assertEqual(pushes, [['push', '--force', 'origin', 'HEAD:refs/heads/risk-report-123']] if changed else [])
                self.assertIn(f'changed={str(changed).lower()}', (root / 'output').read_text())


if __name__ == '__main__':
    unittest.main()
