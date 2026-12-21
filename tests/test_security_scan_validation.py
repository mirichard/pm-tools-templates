import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('validate_security_scan', ROOT / 'scripts/validate-security-scan.py')
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)


def sarif(tool, results=0, successful=True, **run_extra):
    run = {'tool': {'driver': {'name': tool, 'rules': [{'id': 'r1'}]}},
           'results': [{'ruleId': 'r1'}] * results,
           'invocations': [{'executionSuccessful': successful}]}
    run.update(run_extra)
    return {'version': '2.1.0', 'runs': [run]}


class SecurityScanValidation(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, value):
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value if isinstance(value, str) else json.dumps(value))
        return str(path)

    def run_cli(self, *args):
        with redirect_stdout(io.StringIO()) as out:
            code = validator.main(list(args))
        return code, out.getvalue()

    def semgrep(self, report, sarif_doc, minimum='2'):
        return self.run_cli('semgrep', '--json', self.write('s.json', report),
                            '--sarif', self.write('s.sarif', sarif_doc), '--min-scanned', minimum)

    def test_semgrep_valid_scan_with_findings_passes(self):
        report = {'results': [{}], 'errors': [{'level': 'warn', 'type': 'Syntax error'}],
                  'paths': {'scanned': ['a.js', 'b.py']}}
        code, out = self.semgrep(report, sarif('Semgrep OSS', results=1))
        self.assertEqual(code, 0, out)
        self.assertIn('2 files, 1 rules, 1 findings, 1 non-fatal', out)

    def test_semgrep_failures_fail_closed(self):
        good = {'results': [], 'errors': [], 'paths': {'scanned': ['a.js', 'b.py']}}
        cases = {
            'fatal error': ({**good, 'errors': [{'level': 'error', 'type': 'InvalidRuleSchemaError'}]}, sarif('Semgrep OSS')),
            'nothing scanned': ({**good, 'paths': {'scanned': []}}, sarif('Semgrep OSS')),
            'unsuccessful run': (good, sarif('Semgrep OSS', successful=False)),
            'no rules': (good, {'version': '2.1.0', 'runs': [{'tool': {'driver': {'name': 'Semgrep OSS', 'rules': []}}, 'results': []}]}),
            'wrong SARIF version': (good, {**sarif('Semgrep OSS'), 'version': '2.0.0'}),
            'mismatched counts': (good, sarif('Semgrep OSS', results=3)),
        }
        for name, (report, doc) in cases.items():
            with self.subTest(name):
                code, out = self.semgrep(report, doc)
                self.assertEqual(code, 1, out)
                self.assertIn('::error::', out)

    def test_missing_or_corrupt_output_fails(self):
        code, _ = self.run_cli('semgrep', '--json', str(self.dir / 'absent.json'), '--sarif', str(self.dir / 'absent.sarif'))
        self.assertEqual(code, 1)
        code, _ = self.semgrep('{not json', sarif('Semgrep OSS'))
        self.assertEqual(code, 1)

    def test_codeql_requires_one_sarif_with_coverage(self):
        metrics = {'metricResults': [{'ruleId': 'js/summary/lines-of-code', 'value': 1200}]}
        self.write('codeql/javascript.sarif', sarif('CodeQL', properties=metrics))
        code, out = self.run_cli('codeql', '--sarif-dir', str(self.dir / 'codeql'))
        self.assertEqual(code, 0, out)
        self.assertIn('1200 lines of code', out)
        self.write('empty/javascript.sarif', sarif('CodeQL'))
        self.assertEqual(self.run_cli('codeql', '--sarif-dir', str(self.dir / 'empty'))[0], 1)
        (self.dir / 'none').mkdir()
        self.assertEqual(self.run_cli('codeql', '--sarif-dir', str(self.dir / 'none'))[0], 1)

    def test_codeql_artifacts_do_not_prove_analysis(self):
        for props in ({}, {'metricResults': [{'ruleId': 'js/summary/lines-of-code', 'value': 0}]}):
            self.write('codeql/javascript.sarif',
                       sarif('CodeQL', properties=props, artifacts=[{'location': {'uri': 'a.js'}}]))
            self.assertEqual(self.run_cli('codeql', '--sarif-dir', str(self.dir / 'codeql'))[0], 1)

    def test_checkov_all_skipped_is_not_execution(self):
        report = [{'check_type': 'github_actions', 'summary': {'passed': 0, 'failed': 0, 'skipped': 5}}]
        self.assertEqual(self.run_cli('checkov', '--json', self.write('c.json', report),
                                    '--sarif', self.write('c.sarif', sarif('Checkov')),
                                    '--require', 'github_actions')[0], 1)

    def test_git_secrets_suppressed_match_and_redacted_error(self):
        payload = 'SYNTHETIC_PRIVATE_SENTINEL'
        for raw in (payload, 'fatal: ' + payload):
            code, out = self.run_cli('git-secrets', '--log', self.write('g.txt', raw), '--exit-code', '0')
            self.assertEqual(code, 1)
            self.assertNotIn(payload, out)

    def test_checkov_requires_parsed_frameworks(self):
        report = [{'check_type': 'github_actions', 'summary': {'passed': 5, 'failed': 1, 'skipped': 0, 'parsing_errors': 0}}]
        args = ['checkov', '--json', self.write('c.json', report), '--sarif', self.write('c.sarif', sarif('Checkov', results=1))]
        self.assertEqual(self.run_cli(*args, '--require', 'github_actions')[0], 0)
        self.assertEqual(self.run_cli(*args, '--require', 'github_actions', 'dockerfile')[0], 1)
        broken = [{'check_type': 'github_actions', 'summary': {'passed': 5, 'failed': 0, 'skipped': 0, 'parsing_errors': 2}}]
        args[2] = self.write('c.json', broken)
        self.assertEqual(self.run_cli(*args, '--require', 'github_actions')[0], 1)

    def test_hadolint_requires_reports(self):
        self.assertEqual(self.run_cli('hadolint', self.write('h.sarif', sarif('Hadolint', results=2)))[0], 0)
        self.assertEqual(self.run_cli('hadolint')[0], 1)
        self.assertEqual(self.run_cli('hadolint', self.write('bad.sarif', sarif('Trivy')))[0], 1)

    def test_git_secrets_detects_suppressed_traversal_failure(self):
        clean = self.write('g.txt', '')
        self.assertEqual(self.run_cli('git-secrets', '--log', clean, '--exit-code', '0')[0], 0)
        # git-secrets can exit 0 even when history traversal fails.
        broken = self.write('g2.txt', 'fatal: Failed to traverse parents of commit 0000000\n')
        self.assertEqual(self.run_cli('git-secrets', '--log', broken, '--exit-code', '0')[0], 1)
        found = self.write('g3.txt', 'abc:file.txt:1:[synthetic prohibited pattern line]\n')
        self.assertEqual(self.run_cli('git-secrets', '--log', found, '--exit-code', '1')[0], 1)


if __name__ == '__main__':
    unittest.main()
