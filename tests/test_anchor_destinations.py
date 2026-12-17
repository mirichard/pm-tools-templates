import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('anchor_destinations', ROOT / 'scripts/check-anchor-destinations.py')
CHECK = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = CHECK
SPEC.loader.exec_module(CHECK)
GOOD = '# Guide\n\n<a id="step-one"></a>\n## Step One\n\nInstructions.\n'
BAD = '# Guide\n\n<a id="step-one"></a>\n## Other\n\n## Step One\n\nInstructions.\n'

class RenderedDestinationTests(unittest.TestCase):
    def status(self, markdown):
        return CHECK.analyze(markdown)[2]

    def test_standalone_anchor_at_heading(self):
        self.assertEqual(self.status(GOOD)['step-one'], 'correct')

    def test_wrong_heading_and_embedded_list(self):
        self.assertEqual(self.status(BAD)['step-one'], 'misplaced')
        self.assertEqual(self.status('# Guide\n\n- item\n<a id="step-one"></a>\n\n## Step One\n')['step-one'], 'misplaced')

    def test_hidden_comment_fence_and_inline_copy(self):
        copies = ('\n<!--\n<a id="step-one"></a>\n## Step One\n-->\n'
                  '\n```md\n<a id="step-one"></a>\n## Step One\n```\n'
                  '\n~~~md\n<a id="step-one"></a>\n## Step One\n~~~\n'
                  '\n    <a id="step-one"></a>\n\n`<a id="step-one"></a>`\n')
        self.assertEqual(self.status(GOOD + copies)['step-one'], 'correct')
        self.assertNotIn('step-one', self.status(copies))

    def test_duplicate_even_on_other_element(self):
        self.assertEqual(self.status(GOOD + '\n<span ID=step-one></span>\n')['step-one'], 'duplicate')

    def test_unquoted_attributes_case_sensitive_id_and_name(self):
        self.assertEqual(self.status(GOOD.replace('id="step-one"', 'ID=step-one'))['step-one'], 'correct')
        self.assertEqual(self.status(GOOD.replace('id="step-one"', 'name="step-one"'))['step-one'], 'correct')
        self.assertEqual(self.status(GOOD.replace('step-one', 'STEP-ONE'))['STEP-ONE'], 'unmatched')

    def test_compatibility_aliases_are_not_inferred(self):
        self.assertEqual(self.status(GOOD.replace('step-one', 'legacy-name'))['legacy-name'], 'unmatched')
        self.assertEqual(self.status(GOOD + '\n## Step One\n')['step-one'], 'ambiguous')

    def test_multiple_aliases_at_same_heading(self):
        self.assertEqual(self.status(GOOD.replace('## Step One', '<a name="old-step"></a>\n## Step One'))['step-one'], 'correct')

    def test_hidden_or_self_closing_is_not_valid(self):
        self.assertEqual(self.status(GOOD.replace('></a>', ' hidden></a>'))['step-one'], 'misplaced')
        self.assertEqual(self.status(GOOD.replace('></a>', ' />'))['step-one'], 'malformed')

    def test_non_anchor_ids_not_inferred(self):
        self.assertEqual(self.status(BAD.replace('<a id="step-one"></a>', '<div id="step-one"></div>'))['step-one'], 'unmatched')

    def test_id_inside_heading_is_valid(self):
        self.assertEqual(self.status('## <a id="step-one"></a> Step One\n')['step-one'], 'correct')

    def test_heading_text_with_markup_and_emoji(self):
        self.assertEqual(self.status('<a id="step-one"></a>\n## 📋 **Step One**\n')['step-one'], 'correct')


class RegressionGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('config', 'user.name', 'Test')
        self.file = self.root / 'file with spaces.md'
        self.file.write_text(GOOD)
        (self.root / 'debt.md').write_text(BAD)
        self.git('add', '.'); self.git('commit', '-qm', 'baseline')
        self.base = self.git('rev-parse', 'HEAD').strip()
        self.report = self.root / 'audit.json'

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args], text=True)

    def run_check(self, **kwargs):
        with contextlib.redirect_stdout(io.StringIO()):
            result = CHECK.check(self.root, report=self.report, **kwargs)
        return result, json.loads(self.report.read_text())

    def test_existing_debt_reported_but_not_new_failure(self):
        code, result = self.run_check(base=self.base)
        self.assertEqual(code, 0); self.assertEqual(result['summary']['issues'], 1)
        self.assertEqual(result['summary']['regressions'], 0)
        self.assertEqual(result['summary']['files_checked'], 2)

    def test_new_misplacement_fails(self):
        self.file.write_text(BAD)
        code, result = self.run_check(base=self.base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['kind'], 'misplaced')

    def test_new_hidden_only_missing_id_fails(self):
        self.file.write_text(GOOD.replace('<a id="step-one"></a>', '<!-- <a id="step-one"></a> -->'))
        code, result = self.run_check(base=self.base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['kind'], 'missing')

    def test_duplicate_count_increase_fails(self):
        debt = self.root / 'debt.md'; debt.write_text(GOOD + '\n<a id="step-one"></a>\n')
        self.git('add', 'debt.md'); self.git('commit', '-qm', 'duplicate debt')
        base = self.git('rev-parse', 'HEAD').strip()
        debt.write_text(debt.read_text() + '\n<a id="step-one"></a>\n')
        code, result = self.run_check(base=base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['kind'], 'duplicate')

    def test_new_file_checked_and_untracked_file_ignored(self):
        (self.root / 'ignored.md').write_text(BAD)
        code, result = self.run_check(base=self.base)
        self.assertEqual(code, 0); self.assertEqual(result['summary']['files_checked'], 2)
        self.git('add', 'ignored.md'); code, result = self.run_check(base=self.base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['path'], 'ignored.md')

    def test_strict_mode_and_audit_mode(self):
        self.assertEqual(self.run_check(strict=True)[0], 1)
        self.assertEqual(self.run_check()[0], 0)

    def test_invalid_base_and_unreadable_file_not_pass(self):
        with self.assertRaises(subprocess.CalledProcessError): self.run_check(base='not-a-valid-ref')
        self.file.unlink()
        with self.assertRaises(OSError): self.run_check(base=self.base)

class ReadOnlyMaintenanceTests(unittest.TestCase):
    def test_legacy_mutation_flags_reject_without_modifying_document(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            doc = root / 'README.md'
            doc.write_text(BAD)
            for script, flag in ((ROOT / 'check_anchor_links.py', '--auto-fix'),
                                 (ROOT / 'scripts/check_anchor_links.py', '--fix'),
                                 (ROOT / 'scripts/check_anchor_links_filtered.py', '--auto-fix')):
                with self.subTest(script=script):
                    run = subprocess.run([sys.executable, str(script), flag, '--root', tmp],
                                         capture_output=True, text=True)
                    self.assertNotEqual(run.returncode, 0)
                    self.assertEqual(doc.read_text(), BAD)


if __name__ == '__main__':
    unittest.main()
