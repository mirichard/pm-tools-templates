"""Exercise JavaScript and migration-audit process boundaries with local tool fixtures."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/javascript-audit.py'
spec = importlib.util.spec_from_file_location('javascript_audit', SCRIPT)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def report(severity=None):
    totals = dict.fromkeys(audit.SEVERITIES, 0)
    if severity:
        totals[severity] = 1
    return {'auditReportVersion': 2, 'vulnerabilities': {'example': {'severity': severity}} if severity else {},
            'metadata': {'vulnerabilities': {**totals, 'total': int(severity is not None)}}}


class JavascriptAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.project = self.root / 'project'
        self.project.mkdir()
        (self.project / 'package.json').write_text('{}')
        self.output = self.root / 'javascript-audit.json'
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}

    def fake_manager(self, body, code, manager='npm'):
        (self.root / 'fixture').write_text(body)
        command = self.bin / manager
        command.write_text('#!/usr/bin/env python3\nimport os,sys\nfrom pathlib import Path\n'
                           f'root=Path({str(self.root)!r})\n'
                           '(root/"invocations").open("a").write(os.getcwd()+" "+" ".join(sys.argv[1:])+"\\n")\n'
                           'print((root/"fixture").read_text())\nprint("fixture stderr",file=sys.stderr)\n'
                           f'sys.exit({code})\n')
        command.chmod(0o755)
        if manager == 'yarn':
            (self.project / 'yarn.lock').touch()

    def run_audit(self):
        result = subprocess.run(['python3', str(SCRIPT), '--directory', str(self.project),
            '--output', str(self.output), '--attempts', '2', '--retry-delay', '0'],
            env=self.env, cwd=self.root, capture_output=True, text=True)
        return result, json.loads(self.output.read_text())

    def test_clean_report_and_correct_directory(self):
        self.fake_manager(json.dumps(report()), 0)
        result, data = self.run_audit()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(data['total_vulnerabilities'], 0)
        calls = (self.root / 'invocations').read_text().splitlines()
        self.assertEqual(calls, [str(self.project) + ' audit --json --audit-level=info'])

    def test_relative_or_empty_path_cannot_execute_project_tool(self):
        self.fake_manager(json.dumps(report()), 0)
        (self.project / 'bin').mkdir()
        for folder in (self.project, self.project / 'bin'):
            program = folder / 'npm'
            program.write_text('#!/bin/sh\ntouch relative-path-executed\nexit 9\n')
            program.chmod(0o755)
        self.env['PATH'] = os.pathsep.join(('', 'bin', self.env['PATH']))
        result, data = self.run_audit()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(data['total_vulnerabilities'], 0)
        self.assertFalse((self.project / 'relative-path-executed').exists())
        self.assertTrue((self.root / 'invocations').exists())

    def test_vulnerabilities_are_retained_without_retry(self):
        self.fake_manager(json.dumps(report('high')), 1)
        result, data = self.run_audit()
        self.assertEqual(result.returncode, 0)
        self.assertEqual(data['total_vulnerabilities'], 1)
        self.assertEqual(data['audit_exit_code'], 1)
        self.assertEqual(len((self.root / 'invocations').read_text().splitlines()), 1)
        self.assertIn('example', (self.root / 'javascript-audit.attempt-1.stdout.json').read_text())

    def test_invalid_reports_fail_and_replace_stale_success(self):
        cases = ['not json', '{}', '{"vulnerabilities":{}}', '[]',
                 json.dumps({**report(), 'error': {'code': 'E403'}}),
                 json.dumps({**report(), 'metadata': None})]
        for body in cases:
            with self.subTest(body=body):
                self.output.write_text('{"status":"complete","total_vulnerabilities":0}')
                self.fake_manager(body, 1)
                result, data = self.run_audit()
                self.assertEqual(result.returncode, 2)
                self.assertEqual(data['status'], 'operational_error')
                self.assertIsNone(data['total_vulnerabilities'])
                self.assertEqual((self.root / 'javascript-audit.attempt-2.stderr.log').read_text(), 'fixture stderr\n')

    def test_exit_report_mismatches_fail(self):
        for code, body in [(1, report()), (0, report('high')), (127, report())]:
            with self.subTest(code=code):
                self.fake_manager(json.dumps(body), code)
                result, data = self.run_audit()
                self.assertEqual(result.returncode, 2)
                self.assertEqual(data['status'], 'operational_error')

    def test_invalid_counts_and_severities_fail(self):
        for value in [True, -1, '0', None]:
            data = report()
            data['metadata']['vulnerabilities']['high'] = value
            with self.subTest(value=value), self.assertRaises(ValueError):
                audit.validate_report('npm', json.dumps(data), 0)
        data = report('high')
        data['vulnerabilities']['example']['severity'] = 'low'
        with self.assertRaises(ValueError):
            audit.validate_report('npm', json.dumps(data), 1)

    def test_yarn_summary_and_vulnerability_exit_mask(self):
        for severity, code in [(None, 0), ('high', 8)]:
            counts = report(severity)['metadata']['vulnerabilities']
            self.fake_manager(json.dumps({'type': 'auditSummary', 'data': {'vulnerabilities': counts}}), code, 'yarn')
            result, data = self.run_audit()
            self.assertEqual(result.returncode, 0, result.stdout)
            self.assertEqual(data['total_vulnerabilities'], int(severity is not None))

    def test_yarn_error_or_missing_summary_fails(self):
        for body in ['{"type":"info","data":"nothing"}',
                     json.dumps({'type': 'error', 'data': 'registry failed'}) + '\n' + json.dumps({'type':'auditSummary','data':{'vulnerabilities':report()['metadata']['vulnerabilities']}})]:
            self.fake_manager(body, 1, 'yarn')
            result, data = self.run_audit()
            self.assertEqual(result.returncode, 2)
            self.assertEqual(data['status'], 'operational_error')

    def test_workflow_shell_propagates_failure_and_preserves_findings(self):
        workflow = (ROOT / '.github/workflows/dependency-security.yml').read_text()
        function = workflow[workflow.index('          analyze_javascript()'):workflow.index('          analyze_python()')]
        function = function.replace('scripts/javascript-audit.py', str(SCRIPT))
        function = function.replace('--output javascript-audit.json', '--output javascript-audit.json --attempts 2 --retry-delay 0')
        (self.root / 'security-scan').symlink_to(self.project, target_is_directory=True)
        for body, code, expected in [(json.dumps(report('high')), 1, 0), ('{}', 1, 2)]:
            self.fake_manager(body, code)
            result = subprocess.run(['bash', '-e', '-o', 'pipefail', '-c',
                                     function + '\nanalyze_javascript\necho ANALYSIS_COMPLETED'],
                                    cwd=self.root, env=self.env, capture_output=True, text=True)
            self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
            self.assertEqual('ANALYSIS_COMPLETED' in result.stdout, expected == 0)
            data = json.loads(self.output.read_text())
            self.assertEqual(data['total_vulnerabilities'], 1 if expected == 0 else None)

    def test_workflow_uses_strict_runner_without_empty_fallback(self):
        workflow = (ROOT / '.github/workflows/dependency-security.yml').read_text()
        self.assertIn('python3 scripts/javascript-audit.py', workflow)
        self.assertNotIn('echo \'{"vulnerabilities":{}}\'', workflow)
        self.assertIn("raise ValueError('JavaScript audit did not complete successfully')", workflow)
        self.assertNotIn('Security scanning completed successfully!', workflow)
        self.assertIn('ANALYSIS_OUTCOME: ${{ steps.analyze.outcome }}', workflow)


class DependencySecurityFixedModeTests(unittest.TestCase):
    workflow_dir = ROOT / '.github/workflows'

    def setUp(self):
        self.workflow = (self.workflow_dir / 'dependency-security.yml').read_text()

    def test_manual_entries_select_immutable_scopes(self):
        self.assertIn('  workflow_dispatch:\n  workflow_call:\n', self.workflow)
        self.assertNotIn('github.event.inputs.', self.workflow)
        self.assertNotIn('scan_type', self.workflow)
        self.assertEqual(self.workflow.count("SCAN_SCOPE: ${{ inputs.scan_scope || 'all' }}"), 2)
        for scope in ('javascript', 'python', 'ruby'):
            wrapper = (self.workflow_dir / f'dependency-security-{scope}.yml').read_text()
            self.assertEqual(wrapper.split('\non:\n', 1)[1],
                             '  workflow_dispatch:\n\npermissions:\n  contents: read\n\njobs:\n'
                             '  security-scan:\n    uses: ./.github/workflows/dependency-security.yml\n'
                             f'    with:\n      scan_scope: {scope}\n')

    def test_read_only_has_no_issue_or_pr_mutation(self):
        self.assertNotIn('issues: write', self.workflow)
        self.assertNotIn('pull-requests: write', self.workflow)
        self.assertNotIn('gh issue create', self.workflow)
        self.assertNotIn('createComment(', self.workflow)
        self.assertIn('persist-credentials: false', self.workflow)
        self.assertIn('name: security-scan-${{ github.run_number }}', self.workflow)
        self.assertIn('name: security-scan-results-${{ github.run_number }}', self.workflow)
        self.assertIn('ANALYSIS_OUTCOME: ${{ steps.analyze.outcome }}', self.workflow)
        self.assertIn('echo "Scan Scope: $SCAN_SCOPE"', self.workflow)

    def test_actual_scope_routing_and_result_processing_are_preserved(self):
        # Execute the workflow's analysis shell with local mock scanner binaries;
        # no package installation, network access, or GitHub actions occur.
        start = self.workflow.index('          echo "🔍 Analyzing dependencies..."')
        end = self.workflow.index('\n      - name:', start)
        analysis = textwrap.dedent(self.workflow[start:end])
        paths = {'javascript': 'package.json', 'python': 'requirements.txt', 'ruby': 'Gemfile'}
        counts = {'javascript': 2, 'python': 1, 'ruby': 3}
        for scope in ('all', *paths, 'unsupported; touch injected'):
            with self.subTest(scope=scope), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                (root / 'bin').mkdir()
                (root / 'scripts').mkdir()
                (root / 'security-scan').mkdir()
                for manifest in paths.values():
                    (root / 'security-scan' / manifest).touch()
                (root / 'scripts/javascript-audit.py').write_text(
                    'from pathlib import Path\n'
                    'Path("javascript-audit.json").write_text(\'{"status":"complete","total_vulnerabilities":2}\')\n')
                commands = {
                    'pip': '#!/bin/sh\nexit 0\n',
                    'safety': '#!/bin/sh\nprintf \'[{}]\\n\'\n',
                    'bundle': '#!/bin/sh\nif [ "$2" = check ]; then printf \'{"vulnerabilities":[{},{},{}]}\\n\'; fi\n',
                }
                for name, command in commands.items():
                    file = root / 'bin' / name
                    file.write_text(command)
                    file.chmod(0o755)
                env = {**os.environ, 'SCAN_SCOPE': scope,
                       'PATH': str(root / 'bin') + os.pathsep + os.environ['PATH']}
                result = subprocess.run(['bash', '-e', '-o', 'pipefail', '-c', analysis],
                                        cwd=root, env=env, capture_output=True, text=True)
                if scope not in ('all', *paths):
                    self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
                    self.assertFalse((root / 'injected').exists())
                    self.assertFalse((root / 'security-report.json').exists())
                    continue
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                report_data = json.loads((root / 'security-report.json').read_text())['summary']
                expected = counts if scope == 'all' else {scope: counts[scope]}
                self.assertEqual(report_data, {'total_vulnerabilities': sum(expected.values()),
                                               'by_language': expected})
                for language in paths:
                    self.assertEqual((root / f'{language}-audit.json').exists(), language in expected)


class MigrationAuditCommandTests(unittest.TestCase):
    def test_fixed_validator_list_preserves_failure_evidence_and_rejects_relative_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project = root / 'checkout'
            project.mkdir()
            out = root / 'audit.json'
            # The audited checkout owns these data-analysis helpers. Stub only
            # their unrelated analysis; all Git and validator calls below are
            # made by the actual migration-audit CLI.
            fixtures = {
                'scripts/lint_template_metadata.py': 'def metadata(*args): return [], []\n',
                'scripts/migration_pointer.py': 'def pointer_errors(*args): return []\n',
                'scripts/check_migration_links.py': 'def check(*args): return 0, {}\n',
                'meta/migration-inventory.json': '{"moves":[]}',
                'meta/domain-mapping.json': '{"mappings":[]}',
                'templates/templates.json': '{"templates":[]}',
                'README.md': '# Guide\n',
                'TEMPLATE_INDEX.md': '# Index\n',
                'docs/domain-navigation-and-legacy-paths.md': '# Navigation\n',
                **{f'domains/{domain}/README.md': f'# {domain}\n' for domain in
                   ['stakeholder','team','delivery','planning','uncertainty','measurement']},
            }
            for path, content in fixtures.items():
                file = project / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(content)
            subprocess.run(['git', 'init', '-q'], cwd=project, check=True)
            subprocess.run(['git', 'add', '.'], cwd=project, check=True)
            subprocess.run(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                            'commit', '-qm', 'fixture'], cwd=project, check=True)
            expected_sha = subprocess.check_output(['git','rev-parse','HEAD'], cwd=project, text=True).strip()
            trusted_bin = root / 'trusted-bin'
            trusted_bin.mkdir()
            trusted_node = trusted_bin / 'node'
            trusted_node.write_text(f'#!{sys.executable}\nimport sys\n'
                                    'print("ran", *sys.argv[1:])\n'
                                    'print("validator stderr", file=sys.stderr)\n'
                                    'sys.exit(3 if sys.argv[1] == "scripts/validate-curated-templates.js" else 0)\n')
            trusted_node.chmod(0o755)
            (project / 'bin').mkdir()
            for folder in (project, project / 'bin'):
                for tool in ('git', 'node'):
                    program = folder / tool
                    program.write_text('#!/bin/sh\ntouch relative-path-executed\nexit 9\n')
                    program.chmod(0o755)
            env = {**os.environ, 'PATH': os.pathsep.join(('', 'bin', str(trusted_bin), os.environ['PATH']))}
            result = subprocess.run([sys.executable, str(ROOT / 'scripts/audit-post-migration.py'),
                                     '--as-of', '2026-09-19', '--output', str(out)], cwd=project,
                                    env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertFalse((project / 'relative-path-executed').exists())
            evidence = json.loads(out.read_text())
            self.assertEqual(evidence['commit'], expected_sha)
            expected = {
                'sprint10': 'node scripts/validate-sprint-10.mjs',
                'catalog': 'node scripts/validate-curated-templates.js',
                'domains': 'node scripts/sync-catalog-domains.js --check',
                'canonical': 'node scripts/validate-canonical-paths.js',
                'navigation': 'node scripts/validate-domain-navigation.mjs',
                'postcheck': 'node scripts/migration-post-check.mjs',
                'tests': 'node --test tests/catalog-domains.test.cjs tests/migration-post-check.test.mjs tests/domain-navigation.test.mjs tests/reviewed-domain-mapping.test.mjs',
            }
            self.assertEqual(list(evidence['checks']), list(expected))
            for key, command in expected.items():
                record = evidence['checks'][key]
                self.assertEqual(record['command'], command)
                self.assertIn('ran ' + command.removeprefix('node ') + '\n', record['output'])
                self.assertIn('validator stderr\n', record['output'])
                self.assertEqual(record['exit_code'], 3 if key == 'catalog' else 0)


if __name__ == '__main__':
    unittest.main()
