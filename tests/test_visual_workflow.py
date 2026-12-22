"""Exercise the actual inline workflow programs with small synthetic artifacts.

Pull requests are compared against their own base commit (no stored baselines):
incomplete capture evidence fails the check, visual differences are reported for review.

Run: python3 -m unittest discover -s tests -p test_visual_workflow.py
Requires PyYAML, Pillow, numpy, markdown, python-frontmatter, git and Node.
"""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = yaml.safe_load((ROOT / '.github/workflows/visual-regression-testing.yml').read_text())
STANDARD_MATRIX = json.dumps([{'identifier': 'chromium_mobile'}, {'identifier': 'chromium_desktop'}])
HAVE_RENDER_LIBS = all(importlib.util.find_spec(m) for m in ('markdown', 'frontmatter'))


def program(job, name, language):
    step = next(s for s in WORKFLOW['jobs'][job]['steps'] if name in s['name'])
    return step['run'].split(f"{language} - << 'EOF'\n", 1)[1].split('\nEOF', 1)[0]


DISCOVER = program('visual-discovery', 'Discover Visual Test Targets', 'python3')
RENDER = program('template-rendering', 'Render Templates to HTML', 'python3')
COMPARE = program('visual-comparison', 'Perform Visual Comparison', 'python3')
REPORT = program('visual-report', 'Generate Visual Regression Report', 'python3')


def capture_program(side):
    return program('visual-capture', 'Capture Screenshots', 'node').replace(
        '${{ matrix.browser }}', 'chromium').replace('${{ matrix.resolution.name }}', 'mobile').replace(
        '${{ matrix.resolution.width }}', '375').replace('${{ matrix.resolution.height }}', '667').replace(
        '${{ matrix.side }}', side)


GIT_ENV = {'GIT_AUTHOR_NAME': 't', 'GIT_AUTHOR_EMAIL': 't@example.com',
           'GIT_COMMITTER_NAME': 't', 'GIT_COMMITTER_EMAIL': 't@example.com'}


class VisualWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'visual-comparison-results').mkdir()
        (self.root / '.github').mkdir()
        (self.root / '.github/visual-regression-policy.json').write_text(
            (ROOT / '.github/visual-regression-policy.json').read_text())

    def tearDown(self):
        self.temp.cleanup()

    # ---- comparison -------------------------------------------------------------------
    def fixture(self, base='same'):
        """Head screenshots always; base screenshots: 'same', 'new-page' (empty) or None (missing)."""
        for resolution in ('chromium_mobile', 'chromium_desktop'):
            directory = self.root / 'screenshots' / resolution
            directory.mkdir(parents=True)
            (directory / 'manifest.json').write_text(json.dumps({'expected': ['sample.png']}))
            Image.new('RGB', (8, 8), 'white').save(directory / 'sample.png')
            if base is None:
                continue
            baseline = self.root / 'baseline-screenshots' / resolution
            baseline.mkdir(parents=True)
            if base == 'same':
                (baseline / 'manifest.json').write_text(json.dumps({'expected': ['sample.png']}))
                Image.new('RGB', (8, 8), 'white').save(baseline / 'sample.png')
            else:
                (baseline / 'manifest.json').write_text(json.dumps({'expected': []}))

    def compare(self, passed=False, mode='pr_diff', **env):
        result = subprocess.run(['python3', '-c', COMPARE], cwd=self.root,
                                env={**os.environ, 'PYTHONPATH': str(ROOT), 'VISUAL_MODE': mode, 'VISUAL_DIFF_THRESHOLD': '2',
                                     'VISUAL_EXPECTED_MATRIX': STANDARD_MATRIX, **env}, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, passed, result.stdout + result.stderr)
        return json.loads((self.root / 'visual-comparison-results/summary.json').read_text())

    def test_pr_unchanged_screenshots_pass(self):
        self.fixture()
        summary = self.compare(passed=True)
        self.assertEqual((summary['status'], summary['total_comparisons']), ('passed', 2))

    def test_pr_visual_change_is_reported_without_failing(self):
        self.fixture()
        Image.new('RGB', (8, 8), 'black').save(self.root / 'screenshots/chromium_mobile/sample.png')
        summary = self.compare(passed=True)
        self.assertEqual((summary['status'], summary['regressions_found']), ('changes_for_review', 1))

    def test_invalid_threshold_cannot_report_passing_comparison(self):
        self.fixture()
        Image.new('RGB', (8, 8), 'black').save(self.root / 'screenshots/chromium_mobile/sample.png')
        for threshold in ('NaN', 'Infinity', '-1', '100.000000000000001', '101', '1e2', '2junk'):
            with self.subTest(threshold=threshold):
                result = subprocess.run(
                    ['python3', '-c', COMPARE], cwd=self.root,
                    env={**os.environ, 'PYTHONPATH': str(ROOT), 'VISUAL_MODE': 'pr_diff',
                         'VISUAL_DIFF_THRESHOLD': threshold, 'VISUAL_EXPECTED_MATRIX': STANDARD_MATRIX},
                    capture_output=True, text=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((self.root / 'visual-comparison-results/summary.json').exists())

    def test_threshold_accepts_normal_decimal_percentages(self):
        self.fixture()
        for threshold in ('0', '2.5', '100'):
            with self.subTest(threshold=threshold):
                summary = self.compare(passed=True, VISUAL_DIFF_THRESHOLD=threshold)
                self.assertEqual(summary['threshold_percent'], float(threshold))

    def test_bad_threshold_fails_before_discovery_outputs(self):
        (self.root / 'visual-discovery').mkdir()
        self.policy(diff_threshold='NaN')
        result = subprocess.run(
            ['python3', '-c', DISCOVER], cwd=self.root,
            env={**os.environ, 'PYTHONPATH': str(ROOT), 'GITHUB_OUTPUT': str(self.root / 'outputs')},
            capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / 'visual-discovery/targets.json').exists())

    def test_pr_dimension_change_is_reported_without_failing(self):
        self.fixture()
        Image.new('RGB', (16, 16), 'white').save(self.root / 'screenshots/chromium_mobile/sample.png')
        summary = self.compare(passed=True)
        self.assertEqual((summary['status'], summary['regressions_found']), ('changes_for_review', 1))

    def test_pr_new_page_without_base_version_passes(self):
        self.fixture(base='new-page')
        summary = self.compare(passed=True)
        self.assertEqual((summary['status'], summary['new_screenshots']), ('passed', 2))

    def test_pr_missing_base_artifacts_fail(self):
        self.fixture(base=None)
        self.assertEqual(self.compare()['status'], 'incomplete')

    def test_pr_incomplete_base_capture_fails(self):
        self.fixture()
        (self.root / 'baseline-screenshots/chromium_mobile/sample.png').unlink()
        self.assertEqual(self.compare()['status'], 'incomplete')

    def test_full_run_passes_without_any_base(self):
        self.fixture(base=None)
        self.assertEqual(self.compare(passed=True, mode='full')['status'], 'passed')

    def test_no_artifacts_fails(self):
        self.assertEqual(self.compare(mode='full')['status'], 'incomplete')

    def test_missing_matrix_artifact_fails(self):
        self.fixture(base=None)
        (self.root / 'screenshots/chromium_mobile/manifest.json').unlink()
        self.assertEqual(self.compare(mode='full')['status'], 'incomplete')

    def test_missing_expected_capture_fails(self):
        self.fixture(base=None)
        (self.root / 'screenshots/chromium_mobile/sample.png').unlink()
        self.assertEqual(self.compare(mode='full')['status'], 'incomplete')

    def test_corrupt_capture_fails(self):
        self.fixture(base=None)
        (self.root / 'screenshots/chromium_mobile/sample.png').write_text('not an image')
        self.assertEqual(self.compare(mode='full')['status'], 'incomplete')

    def test_selected_nonstandard_matrix_is_required_and_reported(self):
        self.fixture(base=None)
        (self.root / 'screenshots/chromium_mobile').rename(self.root / 'screenshots/chromium_mobile_portrait')
        (self.root / 'screenshots/chromium_desktop').rename(self.root / 'screenshots/chromium_mobile_landscape')
        matrix = json.dumps([{'identifier':'chromium_mobile_portrait'}, {'identifier':'chromium_mobile_landscape'}])
        self.assertEqual(self.compare(passed=True, mode='full', VISUAL_EXPECTED_MATRIX=matrix)['status'], 'passed')
        self.assertEqual(self.compare(mode='full')['status'], 'incomplete')
        (self.root / 'screenshots/chromium_mobile_portrait').rename(self.root / 'screenshots/chromium_mobile')
        self.assertEqual(self.compare(mode='full', VISUAL_EXPECTED_MATRIX=matrix)['status'], 'incomplete')

    def test_empty_duplicate_or_untrusted_matrix_fails(self):
        self.fixture(base=None)
        for matrix in ('[]', '[{"identifier":"chromium_mobile"},{"identifier":"chromium_mobile"}]',
                       '[{"identifier":"../outside"}]'):
            subprocess_result = subprocess.run(
                ['python3', '-c', COMPARE], cwd=self.root,
                env={**os.environ, 'PYTHONPATH': str(ROOT), 'VISUAL_MODE': 'full',
                     'VISUAL_DIFF_THRESHOLD': '2', 'VISUAL_EXPECTED_MATRIX': matrix}, capture_output=True, text=True)
            self.assertNotEqual(subprocess_result.returncode, 0)
            self.assertFalse((self.root / 'visual-comparison-results/summary.json').exists())

    # ---- discovery --------------------------------------------------------------------
    def policy(self, **changes):
        p = self.root / '.github/visual-regression-policy.json'
        p.write_text(json.dumps({**json.loads(p.read_text()), **changes}))

    def discover(self, **env):
        (self.root / 'visual-discovery').mkdir(exist_ok=True)
        result = subprocess.run(['python3', '-c', DISCOVER], cwd=self.root,
                                env={**os.environ, 'PYTHONPATH': str(ROOT), 'GITHUB_OUTPUT': str(self.root / 'outputs'), **env},
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        targets = json.loads((self.root / 'visual-discovery/targets.json').read_text())
        summary = json.loads((self.root / 'visual-discovery/summary.json').read_text())
        return targets, summary

    def test_discovery_deduplicates_overlapping_documentation_targets(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/example.md').write_text('# Example')
        targets, summary = self.discover()
        self.assertEqual([t['path'] for t in targets], ['docs/example.md'])
        self.assertEqual((summary['mode'], summary['sides']), ('full', ['head']))

    def test_reviewed_custom_scope_and_resolution_are_used_for_full_run(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/example.md').write_text('# Example')
        (self.root / 'docs/other.md').write_text('# Other')
        self.policy(test_scope='custom', custom_paths=['docs/example.md'],
                    test_resolution='mobile-only', diff_threshold='3.5')
        targets, summary = self.discover()
        self.assertEqual([t['path'] for t in targets], ['docs/example.md'])
        self.assertEqual((summary['test_scope'], summary['test_resolution'],summary['diff_threshold']),
                         ('custom','mobile-only','3.5'))
        matrix=json.loads((self.root / 'visual-discovery/test_matrix.json').read_text())
        self.assertEqual([m['identifier'] for m in matrix],
                         ['chromium_mobile_portrait','chromium_mobile_landscape'])
        capture=json.loads((self.root / 'visual-discovery/capture_matrix.json').read_text())
        self.assertEqual([m['identifier'] for m in capture['include']],
                         ['chromium_mobile_portrait','chromium_mobile_landscape'])
        self.assertEqual([m['side'] for m in capture['include']],['head','head'])
        self.assertEqual(WORKFLOW['jobs']['visual-capture']['strategy']['matrix'],
                         '${{ fromJSON(needs.visual-discovery.outputs.capture_matrix) }}')

    def test_full_run_rejects_custom_unknown_or_empty_targets(self):
        self.policy(test_scope='custom',custom_paths=['../outside'])
        (self.root / 'visual-discovery').mkdir()
        result=subprocess.run(['python3','-c',DISCOVER],cwd=self.root,
            env={**os.environ,'PYTHONPATH':str(ROOT),'GITHUB_OUTPUT':str(self.root/'outputs')},
            capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertFalse((self.root/'visual-discovery/targets.json').exists())

    def git(self, *args):
        return subprocess.run(['git', *args], cwd=self.root, check=True, capture_output=True,
                              text=True, env={**os.environ, **GIT_ENV}).stdout.strip()

    def test_pull_request_discovery_selects_only_changed_targets(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/a.md').write_text('# A')
        (self.root / 'docs/b.md').write_text('# B')
        self.git('init', '-q')
        self.git('add', '.')
        self.git('commit', '-q', '-m', 'base')
        base = self.git('rev-parse', 'HEAD')
        (self.root / 'docs/a.md').write_text('# A changed')
        (self.root / 'docs/c.md').write_text('# C new')
        self.git('add', '.')
        self.git('commit', '-q', '-m', 'head')
        # A PR's changed policy cannot narrow its own normal comparison.
        self.policy(test_scope='docs-only',test_resolution='mobile-only',diff_threshold='99')
        targets, summary = self.discover(EVENT_NAME='pull_request', PR_BASE_SHA=base)
        self.assertEqual((summary['test_scope'],summary['test_resolution'],summary['diff_threshold']),
                         ('comprehensive','standard','2'))
        self.assertEqual(sorted(t['path'] for t in targets), ['docs/a.md', 'docs/c.md'])
        self.assertEqual((summary['mode'], summary['sides']), ('pr_diff', ['head', 'base']))
        capture=json.loads((self.root/'visual-discovery/capture_matrix.json').read_text())
        self.assertEqual({(m['identifier'],m['side']) for m in capture['include']},
                         {('chromium_mobile','head'),('chromium_mobile','base'),
                          ('chromium_desktop','head'),('chromium_desktop','base')})

    def test_pull_request_without_visual_changes_has_no_targets(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/a.md').write_text('# A')
        (self.root / 'notes.txt').write_text('1')
        self.git('init', '-q')
        self.git('add', '.')
        self.git('commit', '-q', '-m', 'base')
        base = self.git('rev-parse', 'HEAD')
        (self.root / 'notes.txt').write_text('2')
        self.git('add', '.')
        self.git('commit', '-q', '-m', 'head')
        targets, summary = self.discover(EVENT_NAME='pull_request', PR_BASE_SHA=base)
        self.assertEqual((targets, summary['total_targets']), ([], 0))

    # ---- rendering --------------------------------------------------------------------
    def render(self, side, paths):
        (self.root / 'visual-discovery').mkdir()
        (self.root / 'docs').mkdir(exist_ok=True)
        (self.root / 'rendered-templates').mkdir()  # the workflow's shell step runs mkdir -p first
        targets = [{'type': 'documentation', 'path': p, 'name': Path(p).stem, 'category': 'documentation',
                    'priority': 'medium', 'test_scenarios': ['desktop']} for p in paths]
        (self.root / 'visual-discovery/targets.json').write_text(json.dumps(targets))
        return subprocess.run(['python3', '-c', RENDER], cwd=self.root,
                              env={**os.environ, 'VISUAL_SIDE': side}, capture_output=True, text=True)

    def manifest(self):
        return json.loads((self.root / 'rendered-templates/manifest.json').read_text())

    @unittest.skipUnless(HAVE_RENDER_LIBS, 'markdown and python-frontmatter are required')
    def test_base_render_skips_pages_that_do_not_exist_at_base(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/old.md').write_text('# Old')
        result = self.render('base', ['docs/old.md', 'docs/new.md'])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([m['original'] for m in self.manifest()], ['docs/old.md'])

    @unittest.skipUnless(HAVE_RENDER_LIBS, 'markdown and python-frontmatter are required')
    def test_base_render_allows_an_empty_manifest(self):
        result = self.render('base', ['docs/new.md'])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.manifest(), [])

    @unittest.skipUnless(HAVE_RENDER_LIBS, 'markdown and python-frontmatter are required')
    def test_head_render_fails_when_a_target_is_missing(self):
        self.assertNotEqual(self.render('head', ['docs/new.md']).returncode, 0)

    @unittest.skipUnless(HAVE_RENDER_LIBS, 'markdown and python-frontmatter are required')
    def test_head_render_with_no_targets_fails(self):
        self.assertNotEqual(self.render('head', []).returncode, 0)

    # ---- capture ----------------------------------------------------------------------
    def capture(self, mode='ok', side='head', paths=('docs/a/README.md', 'docs/b/README.md')):
        module = self.root / 'site/node_modules/playwright'
        module.mkdir(parents=True)
        module.joinpath('index.js').write_text('''
const fs = require('fs');
const noop = async () => {};
exports.chromium = {launch: async () => ({close: noop, newContext: async () => ({newPage: async () => ({
addStyleTag: noop, goto: noop, waitForLoadState: noop, waitForTimeout: noop,
screenshot: async options => {
 if ('quality' in options) throw new Error('PNG quality is invalid');
 if (process.env.CAPTURE_MODE === 'error') throw new Error('capture failure');
 if (process.env.CAPTURE_MODE !== 'missing') fs.writeFileSync(options.path, 'fixture');
}
})})})};
''')
        (self.root / 'rendered-templates').mkdir()
        manifest = [{'original': p, 'rendered': 'fixture.html', 'test_scenarios': ['dark_theme']} for p in paths]
        (self.root / 'rendered-templates/manifest.json').write_text(json.dumps(manifest))
        output = self.root / 'screenshots/chromium_mobile'
        output.mkdir(parents=True)
        result = subprocess.run(['node', '-e', capture_program(side)], cwd=self.root,
                                env={**os.environ, 'CAPTURE_MODE': mode}, capture_output=True, text=True)
        return result, list(output.glob('*.png'))

    def test_capture_png_options_and_same_basename_are_valid(self):
        result, files = self.capture()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(files), 4)

    def test_capture_errors_fail_job(self):
        result, _ = self.capture('error')
        self.assertNotEqual(result.returncode, 0)

    def test_missing_capture_outputs_fail_job(self):
        result, _ = self.capture('missing')
        self.assertNotEqual(result.returncode, 0)

    def test_base_side_with_no_pages_is_valid(self):
        result, files = self.capture(side='base', paths=())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files, [])

    def test_head_side_with_no_pages_fails(self):
        result, _ = self.capture(side='head', paths=())
        self.assertNotEqual(result.returncode, 0)

    # ---- report -----------------------------------------------------------------------
    def report(self, upstream_ok):
        return subprocess.run(['python3', '-c', REPORT], cwd=self.root,
                              env={**os.environ, 'VISUAL_UPSTREAM_OK': upstream_ok,
                                   'REPORT_TEST_SCOPE': 'comprehensive', 'REPORT_TEST_RESOLUTION': 'standard'}, capture_output=True, text=True)

    def summary_file(self):
        return json.loads((self.root / 'visual-testing-summary.json').read_text())

    def test_report_missing_results_is_not_green(self):
        result = self.report('false')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.summary_file()['status'], 'incomplete')
        self.assertNotIn('All Visual Tests Passing', (self.root / 'visual-regression-report.md').read_text())

    def test_report_upstream_failure_overrides_passing_summary(self):
        self.fixture()
        self.compare(passed=True)
        self.assertEqual(self.report('false').returncode, 0)
        self.assertEqual(self.summary_file()['status'], 'incomplete')

    def test_report_keeps_changes_for_review_status(self):
        self.fixture()
        Image.new('RGB', (8, 8), 'black').save(self.root / 'screenshots/chromium_mobile/sample.png')
        self.compare(passed=True)
        result = self.report('true')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.summary_file()['status'], 'changes_for_review')
        report = (self.root / 'visual-regression-report.md').read_text()
        self.assertIn('Visual changes detected', report)
        self.assertNotIn('All Visual Tests Passing', report)


if __name__ == '__main__':
    unittest.main()


class WorkflowTokenBoundaryTests(unittest.TestCase):
    def load(self, filename):
        return yaml.safe_load((ROOT / ".github" / "workflows" / filename).read_text(encoding="utf-8"))

    def effective(self, workflow, job):
        return workflow["jobs"][job].get("permissions", workflow["permissions"])

    def assert_no_retained_credentials(self, workflow):
        checkouts = [
            step for job in workflow["jobs"].values()
            for step in job["steps"]
            if str(step.get("uses", "")).startswith("actions/checkout@")
        ]
        self.assertTrue(checkouts)
        for step in checkouts:
            self.assertIs(step.get("with", {}).get("persist-credentials"), False)

    def test_monitoring_read_and_alert_write_are_separate(self):
        workflow = self.load("enhanced-monitoring-dashboard.yml")
        self.assertEqual(workflow["permissions"], {"contents": "read"})
        self.assertEqual(self.effective(workflow, "collect-metrics"),
                         {"contents": "read", "actions": "read"})
        self.assertEqual(self.effective(workflow, "generate-alerts"),
                         {"contents": "read", "issues": "write"})
        self.assertEqual(self.effective(workflow, "summary"), {"contents": "read"})
        self.assert_no_retained_credentials(workflow)

    def test_visual_write_token_only_on_report(self):
        workflow = self.load("visual-regression-testing.yml")
        self.assertEqual(workflow["permissions"], {"contents": "read"})
        for job in workflow["jobs"]:
            expected = {"contents": "read"}
            if job == "visual-report":
                expected["pull-requests"] = "write"
            self.assertEqual(self.effective(workflow, job), expected)
        self.assert_no_retained_credentials(workflow)

