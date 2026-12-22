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

    def test_new_broken_links_fail_each_demonstrated_case(self):
        (self.root / 'target.md').write_text('# Target\n\n## Step One\n')
        self.git('add', 'target.md'); self.git('commit', '-qm', 'target')
        base = self.git('rev-parse', 'HEAD').strip()
        for href, kind in (('./missing.md', 'link-missing-target'), ('./missing-dir/', 'link-missing-target'),
                           ('./target.md#does-not-exist', 'link-missing-fragment')):
            with self.subTest(href=href):
                self.file.write_text(GOOD + f'\n[link]({href})\n')
                code, result = self.run_check(base=base)
                self.assertEqual(code, 1)
                self.assertEqual([(r['id'], r['kind']) for r in result['regressions']], [(href, kind)])
        self.file.write_text(GOOD + '\n[link](./target.md#step-one)\n')
        self.assertEqual(self.run_check(base=base)[0], 0)

    def test_existing_broken_link_debt_passes_but_added_copy_fails(self):
        (self.root / 'debt.md').write_text(BAD + '\n[old](gone.md)\n')
        self.git('add', 'debt.md'); self.git('commit', '-qm', 'link debt')
        base = self.git('rev-parse', 'HEAD').strip()
        code, result = self.run_check(base=base)
        self.assertEqual(code, 0); self.assertEqual(result['summary']['broken_links'], 1)
        (self.root / 'debt.md').write_text(BAD + '\n[old](gone.md)\n[again](gone.md)\n')
        self.assertEqual(self.run_check(base=base)[0], 1)

    def test_link_health_counts_links_not_files(self):
        (self.root / 'target.md').write_text('# Target\n')
        (self.root / 'debt.md').write_text(BAD + '\n[ok](target.md) [gone](gone.md) [gone](gone.md) [x](#nowhere)\n'
                                           '[web](https://example.com) [root](/abs)\n')
        self.git('add', '.'); self.git('commit', '-qm', 'links')
        summary = self.run_check()[1]['summary']
        self.assertEqual((summary['links_checked'], summary['broken_link_occurrences'], summary['broken_links']), (4, 3, 2))

    def test_deleting_a_linked_target_fails_the_unchanged_source(self):
        (self.root / 'target.md').write_text('# Target\n')
        self.file.write_text(GOOD + '\n[link](target.md)\n')
        self.git('add', '.'); self.git('commit', '-qm', 'linked')
        base = self.git('rev-parse', 'HEAD').strip()
        self.git('rm', '-q', 'target.md')
        code, result = self.run_check(base=base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['path'], 'file with spaces.md')

    def test_renamed_file_keeps_existing_link_debt(self):
        (self.root / 'docs').mkdir()
        (self.root / 'docs/a.md').write_text('# A\n\n[gone](missing.md)\n')
        self.git('add', '.'); self.git('commit', '-qm', 'debt in a')
        base = self.git('rev-parse', 'HEAD').strip()
        self.git('mv', 'docs/a.md', 'docs/b.md')
        self.assertEqual(self.run_check(base=base)[0], 0)
        (self.root / 'docs/b.md').write_text('# A\n\n[gone](missing.md)\n[new](also-missing.md)\n')
        code, result = self.run_check(base=base)
        self.assertEqual(code, 1); self.assertEqual(result['regressions'][0]['id'], 'also-missing.md')

    def test_strict_mode_and_audit_mode(self):
        self.assertEqual(self.run_check(strict=True)[0], 1)
        self.assertEqual(self.run_check()[0], 0)

    def test_invalid_base_and_unreadable_file_not_pass(self):
        with self.assertRaises(subprocess.CalledProcessError): self.run_check(base='not-a-valid-ref')
        self.file.unlink()
        with self.assertRaises(OSError): self.run_check(base=self.base)

class LinkDestinationTests(unittest.TestCase):
    """#1472: rendered relative links must resolve to tracked files and fragments."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        subprocess.run(['git', '-C', str(self.root), 'init', '-q'], check=True)
        (self.root / 'docs/sub').mkdir(parents=True)
        (self.root / 'docs/target.md').write_text(
            '# Target\n\n<a id="Step-One"></a>\n## Step One\n\n## 📋 Plan & Scope\n\n## Notes\n\n## Notes\n')
        (self.root / 'docs/sub/file name.md').write_text('# Spaced\n')
        (self.root / 'image.png').write_bytes(b'')
        (self.root / 'guide.md').write_text('# Guide\n')
        subprocess.run(['git', '-C', str(self.root), 'add', '.'], check=True)
        self.tree = CHECK.Tree(self.root)

    def findings(self, markdown):
        return dict(CHECK.link_findings('guide.md', CHECK.rendered(markdown), self.tree))

    def test_resolvable_destinations_pass(self):
        valid = ('# Guide\n\n[file](docs/target.md) [dir](docs/sub/) [dir2](./docs)\n'
                 '[id](docs/target.md#step-one) [heading](docs/target.md#-plan--scope) [legacy](docs/target.md#plan-scope)\n'
                 '[dup](docs/target.md#notes-1) [prefixed](docs/target.md#user-content-notes)\n'
                 '[self](#guide) [encoded](docs/sub/file%20name.md) ![img](image.png)\n'
                 '[web](https://example.com/x.md) [root](/pm-tools-templates/) [mail](mailto:a@b.c)\n'
                 '[plain](docs/target.md?plain=1#L3)\n\n```md\n[fenced](missing.md)\n```\n'
                 '<!-- [commented](missing.md) -->\n')
        self.assertEqual(self.findings(valid), {})

    def test_plain_view_only_exempts_actual_line_links(self):
        hrefs = ['docs/target.md?plain=1#missing', 'docs/target.md?notplain=1#L3',
                 'docs/target.md?plain=10#L3', 'docs/target.md?plain=1#L0']
        markdown = ' '.join(f'[x]({href})' for href in hrefs)
        self.assertEqual(self.findings(markdown),
                         {(href, 'link-missing-fragment'): 1 for href in hrefs})
        self.assertEqual(self.findings('[a](docs/target.md?plain=1#L3-L4) '
                                       '[b](docs/target.md?plain=1#notes)'), {})

    def test_demonstrated_false_negatives_are_detected(self):
        found = self.findings('[a](./missing.md) [b](./missing-dir/) [c](docs/target.md#does-not-exist)\n')
        self.assertEqual(found, {('./missing.md', 'link-missing-target'): 1,
                                 ('./missing-dir/', 'link-missing-target'): 1,
                                 ('docs/target.md#does-not-exist', 'link-missing-fragment'): 1})

    def test_other_broken_destinations(self):
        found = self.findings('[up](../outside.md) [self](#nowhere) ![img](missing.png) [case](Docs/target.md)\n')
        self.assertEqual(found, {('../outside.md', 'link-outside-repository'): 1,
                                 ('#nowhere', 'link-missing-fragment'): 1,
                                 ('missing.png', 'link-missing-target'): 1,
                                 ('Docs/target.md', 'link-missing-target'): 1})

    def test_github_slug_keeps_spacing_and_ignores_image_alt(self):
        (self.root / 'docs/target.md').write_text('# T\n\n## Step 1:  Setup\n\n## ![icon](i.png) Overview\n')
        self.tree = CHECK.Tree(self.root)
        self.assertEqual(self.findings('[a](docs/target.md#step-1--setup) [b](docs/target.md#-overview)\n'), {})

    def test_malformed_url_is_a_finding_not_an_aborted_audit(self):
        self.assertEqual(self.findings('<a href="https://[foo">x</a>\n'), {('https://[foo', 'link-malformed'): 1})

    def test_untracked_target_is_not_a_valid_destination(self):
        (self.root / 'local-only.md').write_text('# Local\n')
        self.assertEqual(self.findings('[x](local-only.md)\n'), {('local-only.md', 'link-missing-target'): 1})


class ReadOnlyMaintenanceTests(unittest.TestCase):
    def test_filtered_wrapper_matches_direct_audit_without_rewriting_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'README.md'
            source.write_text(GOOD)
            subprocess.run(['git', '-C', str(root), 'init', '-q'], check=True)
            subprocess.run(['git', '-C', str(root), 'add', '.'], check=True)
            subprocess.run(['git', '-C', str(root), '-c', 'user.name=Test', '-c',
                            'user.email=test@example.invalid', 'commit', '-qm', 'base'], check=True)
            base = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip()
            source.write_text(BAD)
            for args, code in (([], 0), (['--strict'], 1), (['--base', base], 1), (['--base', 'invalid-ref'], 2)):
                with self.subTest(args=args):
                    results = []
                    for script in ('check-anchor-destinations.py', 'check_anchor_links_filtered.py'):
                        report = root / f'{script}.json'
                        run = subprocess.run([sys.executable, str(ROOT / 'scripts' / script), '--root', tmp,
                                              '--report', str(report), *args], cwd=root, capture_output=True, text=True)
                        self.assertEqual(run.returncode, code, run.stderr)
                        results.append((run.stdout, json.loads(report.read_text()) if report.exists() else None))
                    self.assertEqual(*results)
                    self.assertEqual(source.read_text(), BAD)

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
