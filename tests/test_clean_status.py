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
        jobs = self.workflow['jobs']
        generation = jobs['enhanced-clean-status']
        publish = jobs['publish-report']
        delivery = jobs['deliver-email']
        self.assertEqual(generation['permissions'], {'contents': 'read', 'issues': 'read'})
        self.assertEqual(publish['permissions'], {'contents': 'write', 'pull-requests': 'write'})
        self.assertEqual(delivery['permissions'], {'contents': 'read'})
        policy = "${{ needs.enhanced-clean-status.outputs.live_authorized == 'true' }}"
        for job in (publish, delivery):
            self.assertEqual(job['if'], policy)
        self.assertEqual(publish['needs'], 'enhanced-clean-status')
        self.assertEqual(delivery['needs'], ['enhanced-clean-status', 'publish-report'])
        self.assertNotRegex(str(generation), r'EMAIL_(USERNAME|PASSWORD|RECIPIENTS|FROM)|secrets\.PROGRAM_DASHBOARD_URL|secrets\.DETAILED_REPORTS_URL')
        self.assertNotRegex(str(publish), r'EMAIL_(USERNAME|PASSWORD|RECIPIENTS|FROM)')
        for job in jobs.values():
            checkout = next(s for s in job['steps'] if s.get('uses', '').startswith('actions/checkout@'))
            self.assertIs(checkout['with']['persist-credentials'], False)
        mail = next(s for s in delivery['steps'] if s['name'] == 'Send Status Email')
        self.assertEqual(mail['with']['to'], '${{ secrets.EMAIL_RECIPIENTS }}')
        self.assertEqual(mail['with']['from'], '${{ secrets.EMAIL_FROM || secrets.EMAIL_USERNAME }}')
        upload = next(s for s in self.steps if s['name'] == 'Upload validated output')
        self.assertIn('clean-status-preview', upload['with']['name'])
        self.assertIn('clean-status-publication', upload['with']['name'])
        self.assertEqual(upload['with']['if-no-files-found'], 'error')
        self.assertEqual(upload['with']['path'].splitlines(), ['${{ steps.package.outputs.file }}', 'email/status-email.html'])
        names = [step['name'] for step in self.steps]
        self.assertLess(names.index('Validate generated report and email'), names.index('Identify validated output'))
        self.assertLess(names.index('Identify validated output'), names.index('Upload validated output'))
        for key in ('PROGRAM_DASHBOARD_URL', 'DETAILED_REPORTS_URL'):
            generator = next(s for s in self.steps if s['name'] == 'Generate Email Content')
            self.assertTrue(generator['env'][key].startswith("${{ format('https://github.com/"))
        trigger = self.workflow.get('on', self.workflow.get(True))
        self.assertIs(trigger['workflow_dispatch']['inputs']['test_mode']['default'], True)
        self.assertEqual(trigger['workflow_dispatch']['inputs']['report_type']['options'], ['weekly', 'monthly', 'sprint', 'milestone'])
        self.assertEqual(trigger['workflow_dispatch']['inputs']['methodology']['options'], ['agile', 'traditional', 'hybrid'])

    def test_live_branch_authority_and_no_direct_push(self):
        authorize = next(s for s in self.steps if s.get('id') == 'authorize')
        code = authorize['with']['script']
        self.assertIn("context.payload.inputs?.test_mode !== 'false'", code)
        self.assertIn('await github.rest.repos.get(context.repo)', code)
        self.assertIn("context.ref !== 'refs/heads/' + data.default_branch", code)
        self.assertIn('data.full_name !== repository', code)
        self.assertIn("core.setOutput('live_authorized', 'true')", code)
        publish = self.workflow['jobs']['publish-report']
        script = next(s['run'] for s in publish['steps'] if s['name'] == 'Propose report on a reviewable branch')
        self.assertIn('push origin "HEAD:refs/heads/$REPORT_BRANCH"', script)
        self.assertIn('gh pr create --base "$BASE_BRANCH" --head "$REPORT_BRANCH"', script)
        self.assertNotRegex(script, r'git push\s*$|--force')
        self.assertIn('git add -- "$REPORT_FILE"', script)
        deliver = self.workflow['jobs']['deliver-email']['steps']
        names = [step['name'] for step in deliver]
        self.assertLess(names.index('Check configured email delivery'), names.index('Send Status Email'))
        self.assertLess(names.index('Generate and validate delivery-only HTML'), names.index('Send Status Email'))
        self.assertNotIn('actions/upload-artifact', str(deliver))

    def test_email_configuration_fails_closed_without_smtp(self):
        steps = self.workflow['jobs']['deliver-email']['steps']
        script = next(s['run'] for s in steps if s['name'] == 'Check configured email delivery')
        valid = {'SMTP_USERNAME': 'sender@example.invalid', 'SMTP_FROM': 'from@example.invalid',
                 'SMTP_PASSWORD': 'fixture-secret', 'SMTP_TO': 'one@example.invalid, two@example.invalid'}
        for override, ok in [({}, True), ({'SMTP_TO': ''}, False), ({'SMTP_FROM': ''}, False),
                             ({'SMTP_PASSWORD': ''}, False), ({'SMTP_USERNAME': ''}, False),
                             ({'SMTP_TO': 'one@example.invalid\nCc:two@example.invalid'}, False),
                             ({'SMTP_TO': 'not-a-mailbox'}, False)]:
            with self.subTest(override=override):
                env = dict(PATH=os.environ['PATH'], **(valid | override))
                result = subprocess.run(['bash', '-euo', 'pipefail', '-c', script],
                                        env=env, text=True, capture_output=True)
                self.assertEqual(result.returncode == 0, ok)
                self.assertNotIn('fixture-secret', result.stdout + result.stderr)
                self.assertNotIn('one@example.invalid', result.stdout + result.stderr)

    def test_verified_artifact_and_review_branch_with_stubbed_git_and_gh(self):
        package = next(s['run'] for s in self.steps if s.get('id') == 'package')
        publish = next(s['run'] for s in self.workflow['jobs']['publish-report']['steps']
                       if s['name'] == 'Propose report on a reviewable branch')
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            artifact = root / 'artifact'
            report = artifact / 'reports/status/weekly-status-2026-01-02.md'
            email = artifact / 'email/status-email.html'
            report.parent.mkdir(parents=True)
            email.parent.mkdir(parents=True)
            report.write_text('Validated report fixture\n')
            email.write_text('Validated preview fixture\n')
            output = root / 'output'
            env = dict(PATH=os.environ['PATH'], REPORT_TYPE='weekly', REPORT_DATE='2026-01-02',
                       GITHUB_OUTPUT=str(output))
            subprocess.run(['bash', '-euo', 'pipefail', '-c', package], cwd=artifact, env=env, check=True)
            values = dict(line.split('=', 1) for line in output.read_text().splitlines())
            self.assertEqual(values['file'], 'reports/status/weekly-status-2026-01-02.md')
            tools = root / 'tools'
            tools.mkdir()
            trace = root / 'trace'
            # The stub records requested mutations but cannot contact a remote.
            for name in ('git', 'gh'):
                stub = tools / name
                stub.write_text('#!/bin/bash\nprintf "%s %s\\n" "' + name + '" "$*" >> "$TRACE"\n'
                                'if [[ "$1" = diff ]]; then exit 1; fi\n')
                stub.chmod(0o755)
            dest = root / 'dest'
            dest.mkdir()
            run_env = dict(PATH=str(tools) + os.pathsep + os.environ['PATH'], TRACE=str(trace),
                           ARTIFACT_ROOT=str(artifact), REPORT_FILE=values['file'],
                           REPORT_SHA256=values['report_sha256'], EMAIL_SHA256=values['email_sha256'],
                           BASE_BRANCH='main', GITHUB_RUN_ID='100', GITHUB_RUN_ATTEMPT='2')
            with self.subTest('valid artifact'):
                subprocess.run(['bash', '-euo', 'pipefail', '-c', publish], cwd=dest, env=run_env, check=True)
                calls = trace.read_text()
                self.assertEqual((dest / values['file']).read_bytes(), report.read_bytes())
                self.assertIn('HEAD:refs/heads/clean-status-report-100-2', calls)
                self.assertIn('gh pr create --base main --head clean-status-report-100-2', calls)
                self.assertNotIn('HEAD:refs/heads/main', calls)
            for override in ({'REPORT_FILE': '../escape.md'}, {'REPORT_SHA256': '0' * 64},
                             {'EMAIL_SHA256': '0' * 64}):
                with self.subTest(override=override):
                    trace.unlink(missing_ok=True)
                    result = subprocess.run(['bash', '-euo', 'pipefail', '-c', publish], cwd=dest,
                                            env=run_env | override, capture_output=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertFalse(trace.exists(), 'invalid artifact must stop before any git/gh call')

    def test_metric_step_uses_complete_paginated_inventory_and_fails_closed(self):
        metric_script = next(s['run'] for s in self.steps if s.get('id') == 'metrics')
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            stub = root / 'gh'
            # Old gh issue list defaults to 30; emulate this to catch the
            # former self-consistent-but-false denominator with real shell.
            stub.write_text("""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
with open(os.environ['TRACE'], 'a') as trace:
    trace.write(json.dumps(args) + '\\n')
if os.environ.get('GH_FAIL') == 'true':
    sys.exit(1)
pages = json.loads(Path(os.environ['PAGES']).read_text())
if args[:3] == ['api', '--paginate', '--slurp']:
    print(json.dumps(pages))
elif args[:2] == ['issue', 'list']:
    issues = [i for page in pages for i in page if 'pull_request' not in i]
    state = args[args.index('--state') + 1]
    if state != 'all': issues = [i for i in issues if i['state'] == state]
    if '--label' in args:
        label = args[args.index('--label') + 1]
        issues = [i for i in issues if label in {x['name'] for x in i['labels']}]
    if '--jq' in args:
        print(len(issues[:30]))
    else:
        print(json.dumps(issues[:30]))
else:
    sys.exit(2)
""")
            stub.chmod(0o755)
            pages = root / 'pages.json'
            output = root / 'metrics'
            trace = root / 'trace'
            issues = [{'number': n, 'state': 'closed' if n <= 70 else 'open',
                       'closed_at': '2020-01-01T00:00:00Z' if n <= 70 else None,
                       'labels': [{'name': label} for label in (
                           ['strategic'] if n in (1, 71) else
                           ['priority-high', 'high-priority'] if n == 72 else
                           ['critical', 'blocked'] if n == 103 else [])]}
                      for n in range(1, 106)]
            pr = dict(issues[-1], number=106, pull_request={})
            normal = [issues[:100], issues[100:] + [pr]]
            env = dict(PATH=str(root) + os.pathsep + os.environ['PATH'],
                       GITHUB_WORKSPACE=str(ROOT), GITHUB_REPOSITORY='fixture/repository',
                       GITHUB_OUTPUT=str(output), PAGES=str(pages), TRACE=str(trace))
            pages.write_text(json.dumps(normal))
            subprocess.run(['bash', '-euo', 'pipefail', '-c', metric_script],
                           cwd=root, env=env, check=True)
            actual = dict(line.split('=', 1) for line in output.read_text().splitlines())
            self.assertEqual({k: int(actual[k]) for k in ('total_issues', 'open_issues', 'closed_issues',
                                                                  'completion_rate', 'strategic_progress',
                                                                  'high_priority', 'critical_risks', 'blockers')},
                             dict(total_issues=105, open_issues=35, closed_issues=70,
                                  completion_rate=66, strategic_progress=50, high_priority=1,
                                  critical_risks=1, blockers=1))
            calls = [json.loads(line) for line in trace.read_text().splitlines()]
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][:3], ['api', '--paginate', '--slurp'])
            for data, extra in ((normal, {'GH_FAIL': 'true'}),
                                ([issues[:100], issues[99:105]], {}),
                                ({'invalid': 'snapshot'}, {})):
                output.unlink(missing_ok=True)
                pages.write_text(json.dumps(data))
                result = subprocess.run(['bash', '-euo', 'pipefail', '-c', metric_script],
                                        cwd=root, env=env | extra, capture_output=True, text=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(output.exists())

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
                           GITHUB_REPOSITORY='fixture/repository', REPORT_DATE='2026-01-02',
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
                report = (Path(tmp) / 'reports/status/weekly-status-2026-01-02.md').read_text()
                self.assertIn('Issue Closure', report)
                self.assertIn('not project delivery', report)
                self.assertIn('Historical Q3 2025 Planned Timeline', email)
                self.assertIn('Not assessed', email)
                self.assertIn('do not measure delivery', email)
                self.assertNotIn('65%', email)
                self.assertNotIn('Program completion', email)
                self.assertNotIn('No critical actions', email)

    def test_missing_output_fails(self):
        with self.assertRaises(ValueError): status.validate('', '')


class LegacyReportingSafetyTests(unittest.TestCase):
    """Check actual workflow guards across dispatch, schedule, and missing inputs."""

    def test_scheduled_reports_use_a_reviewable_branch(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'status-reporting.yml').read_text())
        generation = workflow['jobs']['status-reporting']
        authorization = workflow['jobs']['authorize-publication']
        job = workflow['jobs']['publish-status']
        self.assertEqual(generation['permissions'], {'contents': 'read', 'issues': 'read'})
        self.assertNotIn('STATUS_REPORT_PR_TOKEN', str(generation))
        checkout = next(step for step in generation['steps'] if step.get('uses', '').startswith('actions/checkout@'))
        self.assertEqual(checkout['with']['ref'], '${{ github.event.repository.default_branch }}')
        self.assertIs(checkout['with']['persist-credentials'], False)
        self.assertEqual(authorization['permissions'], {'contents': 'read'})
        self.assertEqual(job['needs'], ['status-reporting', 'authorize-publication'])
        self.assertEqual(job['permissions'], {'contents': 'write', 'pull-requests': 'write'})
        checkout = next(step for step in job['steps'] if step.get('uses', '').startswith('actions/checkout@'))
        self.assertEqual(checkout['with']['token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertEqual(checkout['with']['ref'], '${{ needs.status-reporting.outputs.base_sha }}')
        self.assertEqual(job['outputs']['report_branch'], '${{ steps.commit.outputs.branch }}')

        commit = next(step for step in job['steps'] if step.get('id') == 'commit')
        self.assertEqual(commit['env']['REPORT_BRANCH'], 'status-report-${{ github.run_id }}')
        self.assertIn('git push origin "HEAD:refs/heads/$REPORT_BRANCH"', commit['run'])
        self.assertNotIn('--force', commit['run'])
        self.assertNotRegex(commit['run'], r'git push\s*$')
        self.assertIn('git update-index --add --cacheinfo', commit['run'])
        self.assertIn('git diff-tree --no-commit-id --no-renames --name-only -r HEAD | verify_paths', commit['run'])

        proposal = next(step for step in job['steps'] if step.get('name') == '📬 Propose Status Report')
        self.assertEqual(proposal['with']['github-token'],
                         '${{ secrets.STATUS_REPORT_PR_TOKEN || github.token }}')
        self.assertIn('github.rest.pulls.create', proposal['with']['script'])

        email_job = workflow['jobs']['monday-email']
        email_steps = email_job['steps']
        self.assertEqual(email_job['env']['REPORT_BRANCH'],
                         '${{ needs.publish-status.outputs.report_branch || github.event.repository.default_branch }}')
        self.assertIn('publish-status', email_job['needs'])
        self.assertFalse(any(re.search(r'\bgit\s+(?:commit|push)\b', step.get('run', ''))
                             for step in email_steps))
        email_generator = next(step for step in email_steps if step.get('name') == '📧 Generate Email Content')
        self.assertIn('blob/${{ env.REPORT_BRANCH }}/${{ needs.status-reporting.outputs.report_file }}',
                      email_generator['run'])
        self.assertIn('actions/runs/${{ github.run_id }}', email_generator['run'])
        email_artifact = next(step for step in email_steps if step.get('name') == 'Upload email content')
        self.assertEqual(email_artifact['with']['name'], 'status-reporting-email')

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
        # Evaluate real YAML job/step conditions and dependency results. Authorization
        # failure is obtained from the actual read-only gate shell, never inferred from
        # an assumed successful CI step.
        evaluator = r"""
        const vm = require('node:vm');
        const fs = require('node:fs');
        const {jobs, cases} = JSON.parse(fs.readFileSync(0, 'utf8'));
        function expression(raw, context) {
          if (raw === undefined) return true;
          const source = raw.replace(/^\$\{\{/, '').replace(/\}\}$/, '').trim()
            .replace(/needs\.([A-Za-z0-9_-]+)/g, (_, id) => 'needs[' + JSON.stringify(id) + ']');
          return Boolean(vm.runInNewContext(source, {
            ...context, always: () => true,
            format: (pattern, ...args) => pattern.replace(/\{(\d+)\}/g, (_, i) => args[Number(i)])
          }, {timeout: 100}));
        }
        process.stdout.write(JSON.stringify(cases.map(c => {
          const outcomes = {}, actions = [];
          function visit(name) {
            if (outcomes[name]) return outcomes[name];
            const job = jobs[name];
            const dependencies = [].concat(job.needs || []);
            const needs = Object.fromEntries(dependencies.map(id => [id, {result: visit(id)}]));
            const ctx = {...c.context, needs};
            const implicitSuccess = !job.if || !job.if.includes('always()');
            if ((implicitSuccess && dependencies.some(id => needs[id].result !== 'success')) ||
                !expression(job.if, ctx)) return outcomes[name] = 'skipped';
            if (c.failedGate === name) return outcomes[name] = 'failure';
            for (const step of job.steps) {
              let kind;
              if ((step.uses || '').startsWith('dawidd6/action-send-mail@')) kind = 'mail';
              else if (/\bgit\s+(?:commit|push)\b/.test(step.run || '')) kind = 'mutation';
              else if ((step.uses || '').startsWith('actions/upload-artifact@')) kind = step.with.name;
              if (kind && expression(step.if, ctx)) actions.push(kind);
            }
            return outcomes[name] = 'success';
          }
          Object.keys(jobs).forEach(visit);
          return actions.sort();
        })));
        """
        scenarios = [
            ('workflow_dispatch', 'true'),
            ('workflow_dispatch', ''),
            ('workflow_dispatch', 'unexpected'),
            ('workflow_dispatch', 'false'),
            ('schedule', ''),
            ('pull_request', 'false'),
        ]
        for filename in ('status-reporting.yml', 'weekly-status-email.yml'):
            workflow = yaml.safe_load((WORKFLOW.parent / filename).read_text())
            trigger = workflow.get('on', workflow.get(True))
            self.assertIs(trigger['workflow_dispatch']['inputs']['test_mode']['default'], True)
            jobs = workflow['jobs']
            gate = 'authorize-publication' if filename == 'status-reporting.yml' else 'authorize-email'
            has_gate = gate in jobs
            cases, expected = [], []
            mutation_count = preview_count = 0
            for job in jobs.values():
                for step in job['steps']:
                    mail = step.get('uses', '').startswith('dawidd6/action-send-mail@')
                    mutation = bool(re.search(r'\bgit\s+(?:commit|push)\b', step.get('run', '')))
                    preview = step.get('uses', '').startswith('actions/upload-artifact@')
                    mutation_count += int(mail or mutation)
                    preview_count += int(preview)
                    if preview:
                        self.assertEqual(step['with']['if-no-files-found'], 'error')
                        self.assertTrue(step['with']['path'])
            self.assertEqual(mutation_count, 2 if filename == 'status-reporting.yml' else 1)
            self.assertEqual(preview_count, 2)
            for event, mode in scenarios:
                for ref in ('refs/heads/main', 'refs/heads/feature', 'refs/tags/main'):
                    for configured in ('true', 'false'):
                        preview_run = event == 'workflow_dispatch' and mode != 'false'
                        requested = event == 'schedule' or (event == 'workflow_dispatch' and mode == 'false')
                        authorized = requested and (not has_gate or ref == 'refs/heads/main')
                        failed_gate = None
                        if has_gate:
                            gate_step = jobs[gate]['steps'][0]
                            result = subprocess.run(
                                ['bash', '-euo', 'pipefail', '-c', gate_step['run']],
                                env=dict(PATH=os.environ['PATH'], EVENT_NAME=event, TEST_MODE=mode,
                                         REQUESTED_REF=ref, DEFAULT_BRANCH='main'),
                                text=True, capture_output=True)
                            self.assertEqual(result.returncode, 0 if authorized else 2,
                                             (filename, event, mode, ref, result.stderr))
                            if result.returncode:
                                failed_gate = gate
                        cases.append({
                            'context': {
                                'github': {'event_name': event, 'ref': ref,
                                           'event': {'inputs': {'test_mode': mode},
                                                     'repository': {'default_branch': 'main'}}},
                                'env': {'EMAIL_CONFIGURED': configured},
                            },
                            'failedGate': failed_gate,
                        })
                        actions = []
                        if filename == 'status-reporting.yml':
                            if has_gate:
                                if event in ('schedule', 'workflow_dispatch'):
                                    actions.append('status-reporting-report-preview')
                                if preview_run or authorized:
                                    actions.append('status-reporting-email')
                            else:
                                if preview_run:
                                    actions.append('status-reporting-report-preview')
                                if event in ('schedule', 'workflow_dispatch'):
                                    actions.append('status-reporting-email')
                            if authorized:
                                actions.append('mutation')
                        else:
                            if event in ('schedule', 'workflow_dispatch'):
                                actions.append('weekly-status-email-report')
                            if (has_gate and event in ('schedule', 'workflow_dispatch')) or (not has_gate and preview_run):
                                actions.append('weekly-status-email-email-preview')
                        if authorized and configured == 'true':
                            actions.append('mail')
                        expected.append(sorted(actions))
            result = subprocess.run(['node', '-e', evaluator],
                                    input=json.dumps({'jobs': jobs, 'cases': cases}),
                                    text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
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
            jobs = workflow['jobs']
            steps = [s for j in jobs.values() for s in j['steps']]
            summary = next(s for s in steps if s.get('name') in ('📧 Email Status Summary', 'Email Status Summary'))
            self.assertEqual(summary['env']['DELIVERY_OUTCOME'], '${{ steps.send_email.outcome }}')
            self.assertTrue(any(s.get('id') == 'send_email' for s in steps))
            scenarios = [
                ('false', 'skipped', 'Email not sent'),
                ('false', 'success', 'completed successfully'),
            ]
            if 'authorize-email' in jobs:
                self.assertIn('authorize-email', jobs['send-email']['needs'])
                self.assertIn(summary, jobs['send-email']['steps'])
            else:
                scenarios.append(('true', 'skipped', 'no reports committed and no email sent'))
            for preview, outcome, message in scenarios:
                env = dict(PATH=os.environ['PATH'], PREVIEW_ONLY=preview, DELIVERY_OUTCOME=outcome)
                result = subprocess.run(['bash', '-euo', 'pipefail', '-c', summary['run']],
                                        env=env, text=True, capture_output=True, check=True)
                self.assertIn(message, result.stdout)
                if outcome == 'skipped':
                    self.assertNotIn('successfully', result.stdout)

    def test_enhanced_status_separates_preview_from_delivery_authority(self):
        live_path = WORKFLOW.parent / 'enhanced-clean-status-workflow.yml'
        preview_path = WORKFLOW.parent / 'enhanced-clean-status-preview.yml'
        live = yaml.safe_load(live_path.read_text())
        preview = yaml.safe_load(preview_path.read_text())
        self.assertNotEqual(live['name'], preview['name'])
        self.assertTrue(preview['name'].endswith('(Preview)'))
        for workflow in (live, preview):
            trigger = workflow.get('on', workflow.get(True))
            self.assertEqual(set(trigger), {'workflow_dispatch'})
            self.assertFalse(trigger['workflow_dispatch'])
            self.assertEqual(workflow['permissions'], {'contents': 'read'})
            self.assertEqual(workflow['jobs']['enhanced-clean-status']['permissions'],
                             {'contents': 'read', 'issues': 'read'})

        live_steps = live['jobs']['enhanced-clean-status']['steps']
        preview_steps = preview['jobs']['enhanced-clean-status']['steps']
        sender = next(step for step in live_steps if step['name'] == '📧 Send Enhanced Status Email')
        self.assertEqual(sender['if'], "${{ steps.delivery-ref.outputs.authorized == 'true' && steps.delivery-config.outputs.ready == 'true' }}")
        self.assertEqual(sender['id'], 'send-email')
        self.assertNotIn('env', live)
        self.assertEqual(sender['with']['to'], '${{ secrets.EMAIL_RECIPIENTS }}')
        self.assertEqual(sender['with']['from'], '${{ secrets.EMAIL_USERNAME }}')
        # A preview never has access to a delivery action or SMTP secrets.
        self.assertNotIn('secrets.EMAIL_', preview_path.read_text())
        self.assertNotIn('action-send-mail', preview_path.read_text())
        self.assertNotIn('MAIL_RECIPIENTS', preview_path.read_text())
        for name in ('📊 Collect Project Metrics', '📧 Generate Issue'):
            self.assertEqual(next(s for s in live_steps if s['name'] == name),
                             next(s for s in preview_steps if s['name'] == name))
        for steps in (live_steps, preview_steps):
            self.assertIs(next(s for s in steps if s['name'] == '📋 Checkout Code')['with']['persist-credentials'], False)
        live_summary = next(s for s in live_steps if s['name'] == '✅ Completion Summary')
        preview_summary = next(s for s in preview_steps if s['name'] == '✅ Completion Summary')
        self.assertEqual(live_summary['env']['TEST_MODE'], 'false')
        self.assertEqual(live_summary['env']['SEND_OUTCOME'], '${{ steps.send-email.outcome }}')
        self.assertEqual(preview_summary['env']['TEST_MODE'], 'true')
        self.assertEqual(preview_summary['env']['SEND_OUTCOME'], 'skipped')
        self.assertEqual(live_summary['run'], preview_summary['run'])
        self.assertNotIn('secrets.', live_summary['run'])
        for summary, mode, outcome, message in [
            (preview_summary, 'true', 'skipped', 'Test mode: email not sent'),
            (live_summary, 'false', 'success', 'email sent successfully'),
            (live_summary, 'false', 'skipped', 'Email not sent'),
        ]:
            env = dict(PATH=os.environ['PATH'], TEST_MODE=mode, SEND_OUTCOME=outcome,
                       COMPLETION_RATE='50', HIGH_PRIORITY='1', CRITICAL_RISKS='0',
                       STRATEGIC_PROGRESS='20')
            result = subprocess.run(['bash', '-euo', 'pipefail', '-c', summary['run']],
                                    env=env, text=True, capture_output=True, check=True)
            self.assertIn(message, result.stdout)
            if outcome == 'skipped':
                self.assertNotIn('email sent successfully', result.stdout)

    def test_enhanced_live_delivery_requires_exact_branch_and_explicit_valid_config(self):
        live = yaml.safe_load((WORKFLOW.parent / 'enhanced-clean-status-workflow.yml').read_text())
        steps = live['jobs']['enhanced-clean-status']['steps']
        branch = next(s for s in steps if s.get('id') == 'delivery-ref')
        config = next(s for s in steps if s.get('id') == 'delivery-config')
        self.assertEqual(config['if'], "${{ steps.delivery-ref.outputs.authorized == 'true' }}")
        self.assertFalse(any('secrets.' in str(v) for v in branch['env'].values()))
        def execute(step, env):
            with tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp) / 'output'
                summary = Path(tmp) / 'summary'
                result = subprocess.run(['bash', '-euo', 'pipefail', '-c', step['run']],
                                        env=dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output),
                                                 GITHUB_STEP_SUMMARY=str(summary), **env),
                                        capture_output=True, text=True, check=True)
                return output.read_text(), result.stdout + result.stderr + (summary.read_text() if summary.exists() else '')
        for event, ref, default, expected in [
            ('workflow_dispatch','refs/heads/main','main',True),
            ('workflow_dispatch','refs/heads/Main','main',False),
            ('workflow_dispatch','refs/heads/feature','main',False),
            ('workflow_dispatch','refs/tags/main','main',False),
            ('workflow_dispatch','refs/heads/main','',False),
            ('schedule','refs/heads/main','main',False),
        ]:
            out, text = execute(branch, dict(REQUEST_EVENT=event, REQUEST_REF=ref, DEFAULT_BRANCH=default))
            self.assertEqual(out, f'authorized={str(expected).lower()}\n')
            self.assertEqual('Email not sent' in text, not expected)
        valid = dict(EMAIL_USERNAME='sender@example.test', EMAIL_PASSWORD='fixture-not-a-password',
                     EMAIL_RECIPIENTS='one@example.test, two+tag@example.test')
        for change, expected in [
            ({},True), ({'EMAIL_USERNAME':''},False), ({'EMAIL_PASSWORD':''},False),
            ({'EMAIL_PASSWORD':'   '},False), ({'EMAIL_RECIPIENTS':''},False),
            ({'EMAIL_RECIPIENTS':'one@example.test, '},False),
            ({'EMAIL_RECIPIENTS':'Display Name <one@example.test>'},False),
            ({'EMAIL_RECIPIENTS':'one@example.test\nBcc: two@example.test'},False),
            ({'EMAIL_USERNAME':'not-an-address'},False),
        ]:
            env = dict(valid, **change)
            out, text = execute(config, env)
            self.assertEqual(out, f'ready={str(expected).lower()}\n')
            self.assertEqual('Email not sent' in text, not expected)
            for value in env.values():
                if value.strip():
                    self.assertNotIn(value,text)
        self.assertNotIn('program-stakeholders@company.com', (WORKFLOW.parent / 'enhanced-clean-status-workflow.yml').read_text())
        self.assertNotIn('program-manager@company.com', (WORKFLOW.parent / 'enhanced-clean-status-workflow.yml').read_text())

    def test_ci_runs_safety_checks_for_both_workflow_changes(self):
        workflow = yaml.safe_load((WORKFLOW.parent / 'lint-templates.yml').read_text())
        trigger = workflow.get('on', workflow.get(True))
        for event in ('pull_request', 'push'):
            for filename in ('status-reporting.yml', 'weekly-status-email.yml', 'enhanced-clean-status-workflow.yml',
                             'enhanced-clean-status-preview.yml'):
                self.assertIn('.github/workflows/' + filename, trigger[event]['paths'])
            self.assertIn('.github/workflows/risk-management.yml', trigger[event]['paths'])
        commands = '\n'.join(s.get('run', '') for j in workflow['jobs'].values() for s in j['steps'])
        self.assertIn('test_clean_status.py', commands)


if __name__ == '__main__':
    unittest.main()

