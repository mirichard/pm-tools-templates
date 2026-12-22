"""Verify that relocated inherited debt never exempts changed or unplanned bodies."""
import base64
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import yaml
import json
import unittest
from scripts import quality_gate_baseline as baseline
from tests import test_template_metadata as fixtures

POINTER, VALID = fixtures.POINTER, fixtures.VALID


class QualityBaselineTests(unittest.TestCase):
    write = fixtures.MetadataTests.write
    git = fixtures.MetadataTests.git
    commit = fixtures.MetadataTests.commit

    def setUp(self):
        fixtures.MetadataTests.setUp(self)
        self.source = 'templates/body with spaces.md'
        self.destination = 'domains/measurement/body.md'
        self.move = dict(source=self.source, destination=self.destination, action='planned-move-not-executed')
        self.save_inventory()
        # A prior navigation file at the destination must not become the baseline.
        self.write(self.destination, '# Compatibility Navigation\nPurpose and usage\n')
        self.base = self.commit()
        self.write(self.destination, VALID)
        self.write(self.source, POINTER.replace('body with spaces.md', '../' + self.destination))
        self.move.update(action='executed-move-with-legacy-pointer',
                         execution={'pre_move_source_sha256': hashlib.sha256(VALID.encode()).hexdigest()})
        self.save_inventory()

    def save_inventory(self):
        self.write('meta/migration-inventory.json', json.dumps({'moves': [self.move]}))

    def test_original_source_replaces_previous_navigation_baseline(self):
        self.assertEqual(baseline.migration_sources(self.root, self.base), {self.destination: self.source})

    def test_changed_body_receives_no_debt_transfer(self):
        self.write(self.destination, VALID + 'Changed\n')
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_wrong_hash_receives_no_debt_transfer(self):
        self.move['execution']['pre_move_source_sha256'] = '0' * 64
        self.save_inventory()
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_non_string_hash_receives_no_debt_transfer(self):
        self.move['execution']['pre_move_source_sha256'] = None
        self.save_inventory()
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_wrong_pointer_receives_no_debt_transfer(self):
        self.write(self.source, POINTER)
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_template_with_appended_canonical_link_receives_no_debt_transfer(self):
        self.write(self.source, VALID + '\n**Canonical location:** '
                   '[Open template](../' + self.destination + ')\n')
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_invalid_navigation_receives_no_debt_transfer(self):
        pointer = POINTER.replace('body with spaces.md', '../' + self.destination)
        variants = {
            'extra link': pointer + '\n[Another link](../' + self.destination + ')\n',
            'template list': pointer + '\n- Template body item\n',
            'oversized body': pointer + '\n' + 'x' * 2201,
            'missing declaration': pointer.replace('navigation guidance only', 'a template'),
        }
        for name, content in variants.items():
            with self.subTest(name=name):
                self.write(self.source, content)
                self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_unplanned_destination_receives_no_debt_transfer(self):
        self.move['destination'] = 'domains/measurement/other.md'
        self.write(self.move['destination'], VALID)
        self.save_inventory()
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})

    def test_symlink_receives_no_debt_transfer(self):
        path = self.root / self.destination
        path.unlink()
        self.write('other.md', VALID)
        path.symlink_to(self.root / 'other.md')
        self.assertEqual(baseline.migration_sources(self.root, self.base), {})


class QualityWorkflowSecurityTests(unittest.TestCase):
    def setUp(self):
        source = Path(__file__).resolve().parents[1] / '.github/workflows/quality-gates.yml'
        self.workflow = yaml.safe_load(source.read_text())
        self.check = self.workflow['jobs']['quality-enforcement']
        self.steps = self.check['steps']

    @staticmethod
    def run_step(script, cwd, env, *, check=True):
        return subprocess.run(['bash', '-e', '-c', script], cwd=cwd, env=env,
                              capture_output=True, check=check, text=True)

    @staticmethod
    def outputs(path):
        return dict(line.split('=', 1) for line in path.read_text().splitlines())

    def test_required_check_and_manual_controls_are_preserved(self):
        trigger = self.workflow.get('on', self.workflow.get(True))
        self.assertEqual(trigger['workflow_dispatch']['inputs']['check_type']['options'],
                         ['comprehensive', 'template-validation', 'documentation-check', 'compliance-review'])
        self.assertEqual(trigger['workflow_dispatch']['inputs']['check_type']['default'], 'comprehensive')
        self.assertEqual(self.check['name'], 'Quality Gate Enforcement')
        self.assertEqual(self.check['permissions'], {'contents': 'read'})
        checkout = next(step for step in self.steps if step.get('uses', '').startswith('actions/checkout@'))
        self.assertIs(checkout['with']['persist-credentials'], False)
        reporter = self.workflow['jobs']['comment-pr']
        self.assertEqual(reporter['permissions'], {'pull-requests': 'write'})
        self.assertEqual(reporter['needs'], 'quality-enforcement')
        self.assertIn("github.event_name == 'pull_request'", reporter['if'])
        self.assertIn("comment_ready == 'true'", reporter['if'])
        self.assertIn('!cancelled()', reporter['if'])
        self.assertNotIn('actions/checkout', str(reporter))
        self.assertNotIn('gh issue create', str(self.workflow))
        self.assertNotIn('checks: write', str(self.workflow))
        selectors = {s['id']: s['if'] for s in self.steps
                     if s.get('id') in ('template-validation', 'documentation-check', 'compliance-check')}
        self.assertEqual(selectors, {
            'template-validation': "github.event.inputs.check_type == 'template-validation' || github.event.inputs.check_type == 'comprehensive' || github.event_name == 'pull_request'",
            'documentation-check': "github.event.inputs.check_type == 'documentation-check' || github.event.inputs.check_type == 'comprehensive'",
            'compliance-check': "github.event.inputs.check_type == 'compliance-review' || github.event.inputs.check_type == 'comprehensive'",
        })

    def test_filename_and_output_delimiter_remain_literal_comment_data(self):
        validate = next(s['run'] for s in self.steps if s.get('id') == 'template-validation')
        validate = validate.replace('${{ env.MIN_TEMPLATE_SIZE }}', '500')
        prepare = next(s['run'] for s in self.steps if s.get('id') == 'comment')
        reporter = self.workflow['jobs']['comment-pr']['steps'][0]['run']
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # This inert fixture only prints a marker if interpreted as shell;
            # the candidate must leave the complete filename literal.
            names = ['template$(printf${IFS}QUALITY_FIXTURE).md', 'template with space.md',
                     'template\nEOF\nfixture.md', 'template\\nEOF.md']
            for name in names:
                (root / name).write_text('short content\n')
            output = root / 'output'
            env = dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output))
            self.run_step(validate, root, env)
            values = self.outputs(output)
            self.assertEqual(set(values), {'validation_errors', 'validation_warnings', 'validation_report_b64'})
            self.assertEqual(int(values['validation_errors']), len(names))
            report = base64.b64decode(values['validation_report_b64']).decode()
            for name in names:
                self.assertIn(name, report)
            output.unlink()
            comment_env = dict(env, QUALITY_ICON='❌', QUALITY_STATUS='FAILED', CHECKS_EXECUTED='1', TOTAL_ERRORS='4',
                               TOTAL_WARNINGS='8', TEMPLATE_CHANGES='4', WORKFLOW_CHANGES='0',
                               DOC_CHANGES='0', VALIDATION_ERRORS='4', VALIDATION_WARNINGS='8',
                               DOC_ERRORS='0', DOC_WARNINGS='0', SECURITY_ISSUES='0',
                               COMPLIANCE_ISSUES='0', VALIDATION_REPORT_B64=values['validation_report_b64'],
                               DOC_REPORT_B64='', SECURITY_REPORT_B64='')
            self.run_step(prepare, root, comment_env)
            comment = self.outputs(output)
            self.assertEqual(comment['ready'], 'true')
            body = base64.b64decode(comment['body']).decode()
            for name in names:
                self.assertIn(name, body)
            self.assertNotIn('templateQUALITY_FIXTURE.md', body)
            self.assertIn('Quality gate FAILED', body)
            # Actual reporter consumes the same bytes but gh is a local stub.
            gh = root / 'gh'
            gh.write_text('#!/bin/bash\nwhile [[ "$#" -gt 0 ]]; do\n'
                          'if [[ "$1" == --body-file ]]; then cp -- "$2" "$CAPTURE"; exit 0; fi\n'
                          'shift; done\nexit 1\n')
            gh.chmod(0o755)
            capture = root / 'capture'
            self.run_step(reporter, root, dict(PATH=str(root) + os.pathsep + os.environ['PATH'],
                                              PR_NUMBER='12', GH_REPO='fixture/repo',
                                              COMMENT_B64=comment['body'], CAPTURE=str(capture)))
            self.assertEqual(capture.read_text(), body)

    def test_documentation_and_compliance_reports_are_single_line_encoded(self):
        docs = next(s['run'] for s in self.steps if s.get('id') == 'documentation-check')
        compliance = next(s['run'] for s in self.steps if s.get('id') == 'compliance-check')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'docs').mkdir()
            (root / '.github/workflows').mkdir(parents=True)
            (root / 'README.md').write_text('TODO [missing](missing.md)\n')
            (root / 'CONTRIBUTING.md').write_text('Fixture\n')
            (root / 'docs/index.md').write_text('Fixture\n')
            sensitive = 'sensitive report\nEOF.md'
            (root / sensitive).write_text('password fixture\n')
            (root / '.github/workflows/a workflow.yml').write_text('permissions: write-all\n')
            output = root / 'output'
            env = dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output))
            self.run_step(docs, root, env)
            values = self.outputs(output)
            self.assertEqual(set(values), {'doc_errors', 'doc_warnings', 'doc_report_b64'})
            self.assertEqual(values['doc_errors'], '1')
            self.assertEqual(values['doc_warnings'], '1')
            self.assertIn('missing.md', base64.b64decode(values['doc_report_b64']).decode())
            output.unlink()
            self.run_step(compliance, root, env)
            values = self.outputs(output)
            self.assertEqual(set(values), {'security_issues', 'compliance_issues', 'security_report_b64'})
            report = base64.b64decode(values['security_report_b64']).decode()
            self.assertIn(sensitive, report)
            self.assertIn('a workflow.yml', report)

    def test_failure_thresholds_and_non_numeric_report_rejected(self):
        calculate = next(s['run'] for s in self.steps if s.get('id') == 'quality-report')
        fail = next(s['run'] for s in self.steps if s['name'] == '❌ Fail Check if Quality Gate Failed')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output = root / 'output'
            for errors, warnings, expected in [('0', '3', 'PASSED'), ('0', '4', 'PASSED_WITH_WARNINGS'),
                                                ('0', '10', 'PASSED_WITH_WARNINGS'),
                                                ('0', '11', 'FAILED'), ('1', '0', 'FAILED')]:
                with self.subTest(errors=errors, warnings=warnings):
                    output.unlink(missing_ok=True)
                    env = dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output),
                               EVENT_NAME='pull_request', TEMPLATE_OUTCOME='success', DOC_OUTCOME='skipped', SECURITY_OUTCOME='skipped',
                               TEMPLATE_ERRORS=errors, DOC_ERRORS='0', SECURITY_ISSUES='0',
                               TEMPLATE_WARNINGS=warnings, DOC_WARNINGS='0')
                    self.run_step(calculate, root, env)
                    self.assertEqual(self.outputs(output)['quality_status'], expected)
                    if expected == 'FAILED':
                        result = self.run_step(fail, root, dict(env, TOTAL_ERRORS=errors, CHECKS_EXECUTED='1'), check=False)
                        self.assertEqual(result.returncode, 1)
            output.unlink()
            bad = self.run_step(calculate, root, dict(env, TEMPLATE_ERRORS='unexpected'), check=False)
            self.assertNotEqual(bad.returncode, 0)
            self.assertFalse(output.exists())

    def test_no_completed_checks_do_not_claim_a_pass(self):
        calculate = next(s['run'] for s in self.steps if s.get('id') == 'quality-report')
        summary = next(s['run'] for s in self.steps if s['name'] == '🎯 Summary')
        fail = next(s['run'] for s in self.steps if s['name'] == '❌ Fail Check if Quality Gate Failed')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output = root / 'output'
            for event, expected in [('issues', 'NOT_APPLICABLE'), ('pull_request', 'FAILED'),
                                    ('workflow_dispatch', 'FAILED')]:
                with self.subTest(event=event):
                    output.unlink(missing_ok=True)
                    env = dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output), EVENT_NAME=event,
                               TEMPLATE_OUTCOME='skipped', DOC_OUTCOME='skipped', SECURITY_OUTCOME='skipped',
                               TEMPLATE_ERRORS='0', DOC_ERRORS='0', SECURITY_ISSUES='0',
                               TEMPLATE_WARNINGS='0', DOC_WARNINGS='0')
                    self.run_step(calculate, root, env)
                    values = self.outputs(output)
                    self.assertEqual(values['quality_status'], expected)
                    self.assertEqual(values['checks_executed'], '0')
                    result = self.run_step(summary, root, dict(env, QUALITY_STATUS=expected,
                                                               CHECKS_EXECUTED='0', TOTAL_ERRORS='0',
                                                               TOTAL_WARNINGS='0'))
                    self.assertNotIn('All quality checks passed', result.stdout)
                    if event == 'issues':
                        self.assertIn('no pass is claimed', result.stdout)
                    else:
                        result = self.run_step(fail, root, dict(env, CHECKS_EXECUTED='0', TOTAL_ERRORS='0'), check=False)
                        self.assertEqual(result.returncode, 1)
                        self.assertIn('No selected quality check completed', result.stdout)

    def test_nul_delimited_changed_filenames_are_counted(self):
        analyze = next(s['run'] for s in self.steps if s.get('id') == 'analysis')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def git(*args):
                return subprocess.check_output(['git', *args], cwd=root, text=True,
                                               stderr=subprocess.DEVNULL).strip()
            git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid')
            git('commit', '--allow-empty', '-qm', 'base')
            base = git('rev-parse', 'HEAD')
            for name in ['docs/file with spaces.md', '.github/workflows/new.yml', 'template\nname.md']:
                p = root / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text('fixture')
            git('add', '.'); git('commit', '-qm', 'head')
            head = git('rev-parse', 'HEAD')
            output = root / 'output'
            self.run_step(analyze, root, dict(PATH=os.environ['PATH'], GITHUB_OUTPUT=str(output),
                                            BASE_SHA=base, HEAD_SHA=head))
            self.assertEqual(self.outputs(output), {'template_changes': '3', 'workflow_changes': '1',
                                                   'doc_changes': '1'})


if __name__ == '__main__':
    unittest.main()
