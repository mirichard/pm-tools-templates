import importlib.util
import copy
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


    def make_compare_fixture(self, name):
        root = self.dir / name
        def result(rule='r1', message='synthetic finding'):
            return {'ruleId': rule, 'message': {'text': message}, 'locations': [
                {'physicalLocation': {'artifactLocation': {'uri': 'a.js'},
                                      'region': {'snippet': {'text': 'synthetic'}, 'startLine': 1, 'startColumn': 1, 'endLine': 1, 'endColumn': 10}}}]}
        def write(path, value):
            self.write(str(Path(name) / path), value)
        def report(tool, findings, **run_extra):
            document = sarif(tool, **run_extra)
            run = document['runs'][0]
            run['tool']['driver']['version'] = '1.0'
            run['results'] = findings
            return document
        write('semgrep.json', {'results': [{'check_id': 'r1', 'path': 'a.js',
                               'start': {'line': 1, 'col': 1}, 'end': {'line': 1, 'col': 10},
                               'extra': {'message': 'synthetic finding'}}], 'errors': [], 'version': '1.0',
                               'paths': {'scanned': ['a.js', 'b.py']}})
        write('semgrep.sarif', report('Semgrep OSS', [result()]))
        for language, filename in (('js', 'javascript'), ('python', 'python')):
            props = {'metricResults': [{'ruleId': language + '/summary/lines-of-code', 'value': 12}],
                     'codeqlConfigSummary': {'queries': ['synthetic-suite']}}
            write(f'secondary-{language}/{filename}.sarif',
                  report('CodeQL', [result()], properties=props, artifacts=[{'location': {'uri': 'a.js'}}]))
        write('standalone-js/javascript.sarif',
              report('CodeQL', [], properties={'metricResults': [{'ruleId': 'js/summary/lines-of-code', 'value': 12}],
                     'codeqlConfigSummary': {'queries': ['standalone-security-suite']}},
                     artifacts=[{'location': {'uri': 'a.js'}}]))
        write('checkov-results/results_json.json', [
            {'check_type': kind, 'results': {'failed_checks': []}, 'summary': {'passed': 3, 'failed': 0, 'skipped': 0,
                                             'parsing_errors': 0, 'checkov_version': '1.0', 'resource_count': 1}}
            for kind in ['dockerfile', 'github_actions']])
        write('checkov-results/results_sarif.sarif', report('Checkov', []))
        write('hadolint-results/dockerfile-1.sarif', report('Hadolint', []))
        return root

    def mutate(self, path, callback):
        value = json.loads(path.read_text())
        callback(value)
        path.write_text(json.dumps(value))

    def compare(self, baseline, candidate):
        return self.run_cli('compare', '--baseline', str(baseline), '--candidate', str(candidate))

    def test_comparison_accepts_removal_and_line_movement(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        self.mutate(b / 'semgrep.json', lambda j: j['results'].clear())
        self.mutate(b / 'semgrep.sarif', lambda j: j['runs'][0]['results'].clear())
        self.mutate(b / 'secondary-js/javascript.sarif',
                    lambda j: j['runs'][0]['results'][0]['locations'][0]['physicalLocation']['region'].update(startLine=99, endLine=99))
        code, out = self.compare(a, b)
        self.assertEqual(code, 0, out)
        self.assertIn('Semgrep: 1 -> 0 findings; 1 removed, 0 introduced', out)

    def test_comparison_rejects_replacement_at_same_total(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        self.mutate(b / 'secondary-js/javascript.sarif',
                    lambda j: j['runs'][0]['results'][0]['message'].update(text='different finding'))
        code, out = self.compare(a, b)
        self.assertEqual(code, 1, out)
        self.assertIn('1 new finding occurrence(s), 1 removed', out)
        self.assertNotIn('different finding', out)

    def test_comparison_rejects_duplicate_occurrence(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        self.mutate(b / 'secondary-python/python.sarif',
                    lambda j: j['runs'][0]['results'].extend(j['runs'][0]['results'][:1]))
        code, out = self.compare(a, b)
        self.assertEqual(code, 1, out)
        self.assertIn('1 new finding occurrence(s)', out)

    def test_standalone_codeql_is_mandatory_and_not_diff_informed(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        path = 'standalone-js/javascript.sarif'
        self.mutate(b / path, lambda j: j['runs'][0]['properties'].update(incrementalMode='diff-informed'))
        code, out = self.compare(a, b)
        self.assertEqual(code, 1, out)
        self.assertIn('Standalone JS CodeQL: incremental output', out)
        c = self.make_compare_fixture('missing')
        (c / path).unlink()
        self.assertEqual(self.compare(a, c)[0], 1)
        d = self.make_compare_fixture('new-finding')
        result = json.loads((d / 'secondary-js/javascript.sarif').read_text())['runs'][0]['results'][0]
        self.mutate(d / path, lambda j: j['runs'][0]['results'].append(result))
        code, out = self.compare(a, d)
        self.assertEqual(code, 1, out)
        self.assertIn('Standalone JS CodeQL: 1 new finding occurrence', out)

    def test_comparison_rejects_scope_and_parser_regressions(self):
        a = self.make_compare_fixture('base')
        changes = [
            ('semgrep.json', lambda j: j['paths']['scanned'].pop()),
            ('semgrep.json', lambda j: j['errors'].append({'level': 'warn'})),
            ('semgrep.sarif', lambda j: j['runs'][0]['tool']['driver']['rules'].append({'id': 'extra'})),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['properties'].update(incrementalMode='diff-informed')),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['properties'].update(codeqlConfigSummary={'queries': ['different-suite']})),
            ('secondary-python/python.sarif', lambda j: j['runs'][0]['artifacts'].append({'location': {'uri': 'extra.py'}})),
            ('checkov-results/results_json.json', lambda j: j[0]['summary'].update(skipped=1)),
            ('checkov-results/results_json.json', lambda j: j[0]['summary'].update(passed=2)),
            ('hadolint-results/dockerfile-1.sarif', lambda j: j['runs'][0]['tool']['driver'].update(version='2.0')),
        ]
        for i, (path, mutation) in enumerate(changes):
            with self.subTest(path=path, i=i):
                b = self.make_compare_fixture(f'candidate-{i}')
                self.mutate(b / path, mutation)
                code, out = self.compare(a, b)
                self.assertEqual(code, 1, out)
                self.assertIn('::error::', out)

    def test_comparison_rejects_missing_or_malformed_artifacts(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        (b / 'hadolint-results/dockerfile-1.sarif').unlink()
        self.assertEqual(self.compare(a, b)[0], 1)
        self.assertEqual(self.compare(a, a)[0], 1)
        c = self.make_compare_fixture('malformed')
        self.mutate(c / 'secondary-js/javascript.sarif', lambda j: j['runs'][0]['results'].append({}))
        self.assertEqual(self.compare(a, c)[0], 1)


    def test_independent_comparison_review_cases_fail_closed(self):
        baseline = self.make_compare_fixture('base')
        attacks = [
            ('semgrep.json', lambda j: j['results'][0].update(check_id='different-rule')),
            ('semgrep.json', lambda j: j['results'][0].update(path='different.js')),
            ('semgrep.json', lambda j: j.pop('errors')),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['properties']['metricResults'][0].update(value=1)),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['results'][0].update(partialFingerprints={'primaryLocationLineHash': 'new'})),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['results'][0].update(suppressions=[{'kind': 'inSource'}])),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0]['tool']['driver']['rules'][0].update(properties={'security-severity': '0'})),
            ('secondary-js/javascript.sarif', lambda j: j['runs'][0].pop('invocations')),
            ('checkov-results/results_json.json', lambda j: j[0]['summary'].pop('skipped')),
            ('checkov-results/results_json.json', lambda j: j[0]['summary'].pop('parsing_errors')),
            ('checkov-results/results_json.json', lambda j: j[0]['summary'].pop('resource_count')),
            ('hadolint-results/dockerfile-1.sarif', lambda j: j['runs'][0].update(artifacts=[{'location': {'uri': 'different/Dockerfile'}}])),
        ]
        for i, (path, mutation) in enumerate(attacks):
            with self.subTest(path=path, i=i):
                candidate = self.make_compare_fixture(f'review-{i}')
                self.mutate(candidate / path, mutation)
                code, out = self.compare(baseline, candidate)
                self.assertEqual(code, 1, out)

    def test_comparison_accepts_same_fingerprints_at_changed_lines(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        path = 'secondary-js/javascript.sarif'
        for root in (a, b):
            self.mutate(root / path, lambda j: j['runs'][0]['results'][0].update(
                partialFingerprints={'primaryLocationLineHash': 'stable'}))
        self.mutate(b / path, lambda j: j['runs'][0]['results'][0]['locations'][0]['physicalLocation']['region'].update(startLine=11, endLine=11))
        self.assertEqual(self.compare(a, b)[0], 0)


    def test_comparison_rejects_replacement_among_identical_occurrences(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        def add_semgrep_occurrence(root, line):
            def add_json(j):
                occurrence = copy.deepcopy(j['results'][0])
                occurrence['start']['line'] = line
                occurrence['end']['line'] = line
                j['results'].append(occurrence)
            def add_sarif(j):
                occurrence = copy.deepcopy(j['runs'][0]['results'][0])
                occurrence['locations'][0]['physicalLocation']['region'].update(startLine=line, endLine=line)
                j['runs'][0]['results'].append(occurrence)
            self.mutate(root / 'semgrep.json', add_json)
            self.mutate(root / 'semgrep.sarif', add_sarif)
        add_semgrep_occurrence(a, 10)
        add_semgrep_occurrence(b, 99)
        code, out = self.compare(a, b)
        self.assertEqual(code, 1, out)
        self.assertIn('ambiguous repeated finding', out)


    def test_comparison_rejects_incomplete_scanned_path_inventory(self):
        for i, inventory in enumerate((['b.py'], [None, 'a.js'])):
            a, b = self.make_compare_fixture(f'base-{i}'), self.make_compare_fixture(f'candidate-{i}')
            for root in (a, b):
                self.mutate(root / 'semgrep.json', lambda j: j['paths'].update(scanned=inventory))
            self.assertEqual(self.compare(a, b)[0], 1)

    def test_comparison_rejects_escalated_finding_and_changed_uri_base(self):
        a, b = self.make_compare_fixture('base'), self.make_compare_fixture('candidate')
        self.mutate(b / 'secondary-js/javascript.sarif',
                    lambda j: j['runs'][0]['results'][0].update(level='error'))
        self.assertEqual(self.compare(a, b)[0], 1)
        c = self.make_compare_fixture('candidate-uri')
        self.mutate(c / 'secondary-js/javascript.sarif',
                    lambda j: j['runs'][0]['artifacts'][0]['location'].update(uriBaseId='differentRoot'))
        self.assertEqual(self.compare(a, c)[0], 1)


if __name__ == '__main__':
    unittest.main()
