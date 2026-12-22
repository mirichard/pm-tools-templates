"""Exercise real generation and guard against unsafe dispatch/startup regressions."""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
import yaml

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / '.github/workflows/clean-status-workflow.yml'
spec = importlib.util.spec_from_file_location('status', ROOT / 'scripts/validate-status-output.py')
status = importlib.util.module_from_spec(spec)
spec.loader.exec_module(status)


class CleanStatusTests(unittest.TestCase):
    def setUp(self):
        self.workflow = yaml.safe_load(WORKFLOW.read_text())
        self.steps = self.workflow['jobs']['enhanced-clean-status']['steps']

    def test_safe_mode_skips_delivery_and_mutation(self):
        for name in ('Send Status Email', 'Commit Status Report'):
            step = next(s for s in self.steps if s['name'] == name)
            self.assertEqual(step['if'], '${{ !inputs.test_mode }}')
        mail = next(s for s in self.steps if s['name'] == 'Send Status Email')
        self.assertEqual(mail['with']['to'], '${{ secrets.EMAIL_RECIPIENTS }}')
        self.assertNotIn('MAIL_RECIPIENTS', self.workflow['env'])
        upload = next(s for s in self.steps if s['name'] == 'Upload report preview')
        self.assertEqual(upload['if'], '${{ inputs.test_mode }}')
        for key in ('PROGRAM_DASHBOARD_URL', 'DETAILED_REPORTS_URL'):
            self.assertTrue(self.workflow['env'][key].startswith("${{ inputs.test_mode && format('https://github.com/"))
        trigger = self.workflow.get('on', self.workflow.get(True))
        self.assertEqual(str(trigger['workflow_dispatch']['inputs']['test_mode']['default']).lower(), 'true')

    def test_interpolated_scalars_stay_well_below_expression_limit(self):
        def visit(value):
            if isinstance(value, dict):
                for v in value.values(): visit(v)
            elif isinstance(value, list):
                for v in value: visit(v)
            elif isinstance(value, str) and '${{' in value:
                # GitHub compiles interpolated scalars to format expressions,
                # including the literal text. Keep ample room for escaping.
                self.assertLess(len(value), 10000)
        visit(self.workflow)

    def test_real_report_and_email_without_mail_credentials(self):
        generation = next(s['run'] for s in self.steps if s['name'] == 'Generate Status Report')
        for progress, risks in ((0, 0), (80, 2)):
            values = dict(total_issues=10, open_issues=2, closed_issues=8,
                          completion_rate=80, strategic_progress=progress,
                          high_priority=12, critical_risks=risks, bugs=1,
                          blockers=0, recent_closed=3)
            script = re.sub(r'\$\{\{ steps.metrics.outputs.(\w+) }}',
                            lambda m: str(values[m[1]]), generation)
            with tempfile.TemporaryDirectory() as tmp:
                env = dict(PATH=os.environ['PATH'], REPORT_TYPE='weekly', METHODOLOGY='hybrid',
                           GITHUB_REPOSITORY='fixture/repository',
                           PROGRAM_DASHBOARD_URL='https://example.invalid/dashboard',
                           DETAILED_REPORTS_URL='https://example.invalid/reports',
                           **{k.upper(): str(v) for k, v in values.items()})
                subprocess.run(['bash', '-euo', 'pipefail', '-c', script], cwd=tmp, env=env, check=True)
                result = subprocess.run(['bash', str(ROOT / 'scripts/generate-status-email.sh')],
                                        cwd=tmp, env=env, check=True, capture_output=True, text=True)
                self.assertEqual(result.stderr, '')
                subprocess.run(['python3', str(ROOT / 'scripts/validate-status-output.py')],
                               cwd=tmp, env=env, check=True)
                email = (Path(tmp) / 'email/status-email.html').read_text()
                self.assertIn('fixture/repository/issues', email)
                self.assertIn('80%', email)

    def test_missing_output_fails(self):
        with self.assertRaises(ValueError): status.validate('', '')


class LegacyReportingSafetyTests(unittest.TestCase):
    """Check actual workflow guards across dispatch, schedule, and missing inputs."""

    def test_scheduled_reports_use_a_reviewable_branch(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'status-reporting.yml').read_text())
        job = workflow['jobs']['status-reporting']
        self.assertEqual(job['permissions']['pull-requests'], 'write')

        checkout = next(step for step in job['steps'] if step['name'] == '📥 Checkout Repository')
        self.assertEqual(checkout['with']['token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertEqual(checkout['with']['ref'], '${{ github.event.repository.default_branch }}')
        self.assertEqual(job['outputs']['report_branch'], '${{ steps.commit.outputs.branch }}')

        commit = next(step for step in job['steps'] if step.get('id') == 'commit')
        self.assertEqual(commit['env']['REPORT_BRANCH'], 'status-report-${{ github.run_id }}')
        self.assertIn('git push --force origin "HEAD:refs/heads/$REPORT_BRANCH"', commit['run'])
        self.assertNotRegex(commit['run'], r'git push\s*$')

        proposal = next(step for step in job['steps'] if step['name'] == '📬 Propose Status Report')
        self.assertEqual(proposal['with']['github-token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertIn('github.rest.pulls.create', proposal['with']['script'])

        email_job = workflow['jobs']['monday-email']
        email_steps = email_job['steps']
        self.assertEqual(email_job['env']['REPORT_BRANCH'],
                         '${{ needs.status-reporting.outputs.report_branch || github.event.repository.default_branch }}')
        self.assertFalse(any(re.search(r'\bgit\s+(?:commit|push)\b', step.get('run', ''))
                             for step in email_steps))
        email_generator = next(step for step in email_steps if step['name'] == '📧 Generate Email Content')
        self.assertIn('blob/${{ env.REPORT_BRANCH }}/${{ needs.status-reporting.outputs.report_file }}',
                      email_generator['run'])
        email_artifact = next(step for step in email_steps if step['name'] == 'Upload email content')
        self.assertEqual(email_artifact['if'], '${{ github.event_name == \'schedule\' || github.event_name == \'workflow_dispatch\' }}')

    def test_risk_reports_use_a_reviewable_branch(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'risk-management.yml').read_text())
        job = workflow['jobs']['risk-management']
        self.assertEqual(job['permissions']['pull-requests'], 'write')

        checkout = next(step for step in job['steps'] if step['name'] == '📥 Checkout Repository')
        self.assertEqual(checkout['with']['token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertEqual(checkout['with']['ref'], '${{ github.event.repository.default_branch }}')

        commit = next(step for step in job['steps'] if step.get('id') == 'commit')
        self.assertEqual(commit['env']['RISK_REPORT_BRANCH'], 'risk-report-${{ github.run_id }}')
        self.assertIn('git push --force origin "HEAD:refs/heads/$RISK_REPORT_BRANCH"', commit['run'])
        self.assertNotRegex(commit['run'], r'git push\s*$')

        proposal = next(step for step in job['steps'] if step['name'] == '📬 Propose Risk Report')
        self.assertEqual(proposal['with']['github-token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertIn('github.rest.pulls.create', proposal['with']['script'])

    def test_delivery_and_preview_conditions(self):
        # These conditions use the common JS/GitHub subset (strings, ==, &&, ||).
        # Evaluate the expressions from YAML, not a second copy of the policy.
        evaluator = """
        const vm = require('node:vm');
        const fs = require('node:fs');
        const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
        process.stdout.write(JSON.stringify(cases.map(c =>
          Boolean(vm.runInNewContext(c.expression, c.context, {timeout: 100})))));
        """
        scenarios = [
            ('workflow_dispatch', 'true', False, True),
            ('workflow_dispatch', '', False, True),
            ('workflow_dispatch', 'unexpected', False, True),
            ('workflow_dispatch', 'false', True, False),
            ('schedule', '', True, False),
            ('pull_request', 'false', False, False),
        ]
        for filename in ('status-reporting.yml', 'weekly-status-email.yml'):
            workflow = yaml.safe_load((WORKFLOW.parent / filename).read_text())
            trigger = workflow.get('on', workflow.get(True))
            self.assertIs(trigger['workflow_dispatch']['inputs']['test_mode']['default'], True)
            cases, expected = [], []
            mutation_count = preview_count = 0
            for job in workflow['jobs'].values():
                for step in job['steps']:
                    mail = step.get('uses', '').startswith('dawidd6/action-send-mail@')
                    mutation = bool(re.search(r'\bgit\s+(?:commit|push)\b', step.get('run', '')))
                    preview = step.get('uses', '').startswith('actions/upload-artifact@')
                    report_artifact = preview and step['with']['name'] == 'weekly-status-email-report'
                    status_email_artifact = preview and step.get('name') == 'Upload email content'
                    if not (mail or mutation or preview):
                        continue
                    mutation_count += int(mail or mutation)
                    preview_count += int(preview)
                    self.assertIn('if', step, step['name'])
                    expression = step['if'].removeprefix('${{').removesuffix('}}').strip()
                    if preview:
                        self.assertEqual(step['with']['if-no-files-found'], 'error')
                        self.assertTrue(step['with']['path'])
                    for event, mode, publish, want_preview in scenarios:
                        for configured in ('true', 'false'):
                            cases.append({
                                'expression': expression,
                                'context': {
                                    'github': {'event_name': event, 'event': {'inputs': {'test_mode': mode}}},
                                    'env': {'EMAIL_CONFIGURED': configured},
                                },
                            })
                            if report_artifact or status_email_artifact:
                                expected.append(event in ('schedule', 'workflow_dispatch'))
                            else:
                                expected.append(want_preview if preview else publish and (not mail or configured == 'true'))
            self.assertEqual(mutation_count, 2 if filename == 'status-reporting.yml' else 1)
            self.assertEqual(preview_count, 2)
            result = subprocess.run(['node', '-e', evaluator], input=json.dumps(cases),
                                    text=True, capture_output=True, check=True)
            self.assertEqual(json.loads(result.stdout), expected, filename)

    def test_weekly_reports_are_artifacts_not_main_branch_pushes(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'weekly-status-email.yml').read_text())
        job = workflow['jobs']['status-reporting']
        self.assertEqual(job['permissions']['contents'], 'read')
        self.assertFalse(any(re.search(r'\bgit\s+(?:commit|push)\b', step.get('run', ''))
                             for step in job['steps']))
        report = next(step for step in job['steps']
                      if step.get('with', {}).get('name') == 'weekly-status-email-report')
        self.assertEqual(report['with']['retention-days'], 90)
        self.assertIn('reports/status/', report['with']['path'])
        self.assertIn('metrics/status-data/', report['with']['path'])

    def test_email_summary_does_not_claim_skipped_delivery_succeeded(self):
        for filename in ('status-reporting.yml', 'weekly-status-email.yml'):
            workflow = yaml.safe_load((WORKFLOW.parent / filename).read_text())
            steps = [s for j in workflow['jobs'].values() for s in j['steps']]
            summary = next(s for s in steps if s['name'] == '📧 Email Status Summary')
            self.assertEqual(summary['env']['DELIVERY_OUTCOME'], '${{ steps.send_email.outcome }}')
            self.assertTrue(any(s.get('id') == 'send_email' for s in steps))
            for preview, outcome, message in [
                ('true', 'skipped', 'no reports committed and no email sent'),
                ('false', 'skipped', 'Email not sent'),
                ('false', 'success', 'completed successfully'),
            ]:
                env = dict(PATH=os.environ['PATH'], PREVIEW_ONLY=preview, DELIVERY_OUTCOME=outcome)
                result = subprocess.run(['bash', '-euo', 'pipefail', '-c', summary['run']],
                                        env=env, text=True, capture_output=True, check=True)
                self.assertIn(message, result.stdout)
                if outcome == 'skipped':
                    self.assertNotIn('successfully', result.stdout)

    def test_enhanced_status_explicit_test_mode_cannot_send_email(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'enhanced-clean-status-workflow.yml').read_text())
        steps = workflow['jobs']['enhanced-clean-status']['steps']
        sender = next(step for step in steps if step['name'] == '📧 Send Enhanced Status Email')
        self.assertEqual(sender['if'], '${{ env.EMAIL_CONFIGURED == \'true\' && inputs.test_mode == false }}')
        self.assertEqual(sender['id'], 'send-email')
        summary = next(step for step in steps if step['name'] == '✅ Completion Summary')
        self.assertEqual(summary['env']['TEST_MODE'], '${{ inputs.test_mode }}')
        self.assertEqual(summary['env']['SEND_OUTCOME'], '${{ steps.send-email.outcome }}')
        self.assertNotIn('secrets.', summary['run'])
        for mode, outcome, message in [
            ('true', 'skipped', 'Test mode: email not sent'),
            ('false', 'success', 'email sent successfully'),
            ('false', 'skipped', 'Email not sent'),
        ]:
            env = dict(PATH=os.environ['PATH'], TEST_MODE=mode, SEND_OUTCOME=outcome,
                       COMPLETION_RATE='50', HIGH_PRIORITY='1', CRITICAL_RISKS='0',
                       STRATEGIC_PROGRESS='20')
            result = subprocess.run(['bash', '-euo', 'pipefail', '-c', summary['run']],
                                    env=env, text=True, capture_output=True, check=True)
            self.assertIn(message, result.stdout)
            if outcome == 'skipped':
                self.assertNotIn('email sent successfully', result.stdout)

    def test_ci_runs_safety_checks_for_both_workflow_changes(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'lint-templates.yml').read_text())
        trigger = workflow.get('on', workflow.get(True))
        for event in ('pull_request', 'push'):
            for filename in ('status-reporting.yml', 'weekly-status-email.yml', 'enhanced-clean-status-workflow.yml'):
                self.assertIn('.github/workflows/' + filename, trigger[event]['paths'])
            self.assertIn('.github/workflows/risk-management.yml', trigger[event]['paths'])
        commands = '\n'.join(s.get('run', '') for j in workflow['jobs'].values() for s in j['steps'])
        self.assertIn('test_clean_status.py', commands)


if __name__ == '__main__':
    unittest.main()
