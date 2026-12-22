"""Deterministic metadata policy, pointer structure and Git event fixtures."""
from datetime import date
import json
import hashlib
from pathlib import Path
import subprocess
import tempfile
import unittest

from scripts import lint_template_metadata as lint

ROOT = Path(__file__).resolve().parents[1]
VALID = '---\ntitle: Test template\nmethodology: universal\ncomplexity: starter\nowner: maintainer\nupdated: 2026-09-01\n---\n# Body\n'
POINTER = '''# Test Template — Moved

## Purpose and overview

This file contains navigation guidance only and is not a second template copy.

**Canonical location:** [Open template](<body with spaces.md>)

## Usage instructions

Follow the link to copy or update the maintained template.
'''


class MetadataTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.write('templates/body with spaces.md', VALID)
        self.write('templates/templates.json', json.dumps({'templates': [{'path': 'templates/body with spaces.md'}]}))
        self.git('init', '-q')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('config', 'user.name', 'Fixture')
        self.commit()

    def write(self, path, content):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(content)

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args], stderr=subprocess.DEVNULL).decode().strip()

    def commit(self):
        self.git('add', '.')
        self.git('commit', '-qm', 'fixture')
        return self.git('rev-parse', 'HEAD')

    def test_migration_debt_requires_identical_checkpoint_body_and_valid_pointer(self):
        source = 'templates/body with spaces.md'
        destination = 'domains/delivery/body.md'
        body = VALID.replace('complexity: starter', 'complexity: basic')
        self.write(source, body)
        move = dict(source=source, destination=destination, action='planned-move-not-executed')
        self.write('meta/migration-inventory.json', json.dumps({'moves': [move]}))
        base = self.commit()
        self.write(destination, body)
        self.write(source, POINTER.replace('body with spaces.md', '../domains/delivery/body.md'))
        move['action'] = 'executed-move-with-legacy-pointer'
        move['execution'] = {'pre_move_source_sha256': hashlib.sha256(body.encode()).hexdigest()}
        self.write('meta/migration-inventory.json', json.dumps({'moves': [move]}))
        self.write('templates/templates.json', json.dumps({'templates': [{'path': destination, 'alternate_paths': [source]}]}))
        self.commit()
        transfer = lint.unchanged_migration_debt(self.root, base, {source})
        self.assertEqual(transfer, {destination: ['invalid complexity']})
        result = lint.lint(self.root, {source, destination}, {source}, old_primary={source}, migration_debt=transfer)
        self.assertFalse(result['errors'])
        self.assertIn(destination + ': invalid complexity', result['inherited_debt'])
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, set()), {})
        self.write(destination, body + 'Changed body\n')
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, {source}), {})
        self.assertTrue(lint.lint(self.root, {destination}, {source}, old_primary={source})['errors'])
        self.write(destination, body)
        move['execution']['pre_move_source_sha256'] = '0' * 64
        self.write('meta/migration-inventory.json', json.dumps({'moves': [move]}))
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, {source}), {})
        move['execution']['pre_move_source_sha256'] = hashlib.sha256(body.encode()).hexdigest()
        self.write('meta/migration-inventory.json', json.dumps({'moves': [move]}))
        self.write(source, POINTER.replace('body with spaces.md', 'missing.md'))
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, {source}), {})
        self.write('navigation.md', POINTER.replace('body with spaces.md', '../domains/delivery/body.md'))
        (self.root / source).unlink()
        (self.root / source).symlink_to(self.root / 'navigation.md')
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, {source}), {})
        (self.root / source).unlink()
        (self.root / source).mkdir()
        self.assertEqual(lint.unchanged_migration_debt(self.root, base, {source}), {})


    def test_valid_canonical_and_universal(self):
        self.assertEqual(lint.metadata(VALID, date(2026, 9, 11)), ([], []))

    def test_missing_metadata(self):
        self.assertTrue(lint.metadata('# Template')[0])
        self.assertTrue(lint.metadata(VALID.replace('owner: maintainer\n', ''))[0])

    def test_invalid_metadata(self):
        for old, new in [('universal', 'unknown'), ('starter', 'hard'), ('2026-09-01', '2026-02-30'),
                         ('owner: maintainer', 'owner: [a, b]'), ('title: Test template', 'title: " "')]:
            self.assertTrue(lint.metadata(VALID.replace(old, new))[0])

    def test_duplicate_yaml_keys_fail(self):
        self.assertTrue(lint.metadata(VALID.replace('owner: maintainer', 'owner: first\nowner: second'))[0])

    def test_valid_pointer_with_spaces(self):
        self.assertEqual(lint.classify('templates/legacy.md', POINTER, set()), 'pointer')
        self.assertEqual(lint.pointer_errors(self.root, 'templates/legacy.md', POINTER), [])

    def test_missing_destination(self):
        self.assertTrue(lint.pointer_errors(self.root, 'templates/legacy.md', POINTER.replace('body with spaces.md', 'missing.md')))

    def test_malformed_pointer(self):
        self.assertTrue(lint.pointer_errors(self.root, 'templates/legacy.md', POINTER.replace('## Usage instructions', '## Template')))

    def test_body_plus_pointer_fails(self):
        for content in (VALID + POINTER, POINTER + '\n## Full Template\n| Task | Owner |\n', POINTER + 'body ' * 500):
            self.assertTrue(lint.pointer_errors(self.root, 'templates/legacy.md', content))

    def test_support_and_catalog_identity(self):
        self.assertEqual(lint.classify('templates/README.md', '# Guide', set()), 'support')
        self.assertEqual(lint.classify('templates/excel/Testing_Instructions.md', '# Guide', set()), 'support')
        self.assertEqual(lint.classify('templates/README.md', '# Body', {'templates/README.md'}), 'canonical')
        self.assertEqual(lint.classify('domains/team/new-template.md', '# Body', set()), 'canonical')
        self.assertEqual(lint.classify('docs/spec.md', 'navigation only', set()), 'support')

    def test_changed_canonical_blocks_while_debt_is_visible(self):
        self.write('templates/body with spaces.md', '# Missing metadata')
        identities = {'templates/body with spaces.md'}
        result = lint.lint(self.root, set(), identities)
        self.assertFalse(result['errors'])
        self.assertTrue(result['inherited_debt'])
        self.assertTrue(lint.lint(self.root, identities, identities)['errors'])

    def test_catalog_addition_validates_unchanged_body(self):
        self.write('templates/new.md', '# Missing metadata')
        self.commit()
        self.write(lint.CATALOG, json.dumps({'templates': [{'path': 'templates/new.md'}]}))
        self.assertTrue(lint.lint(self.root, {lint.CATALOG}, {'templates/body with spaces.md'})['errors'])

    def test_catalog_removal_does_not_exempt_changed_body(self):
        self.write(lint.CATALOG, json.dumps({'templates': []}))
        self.write('templates/body with spaces.md', '# Missing metadata')
        self.assertTrue(lint.lint(self.root, {lint.CATALOG, 'templates/body with spaces.md'},
                                  {'templates/body with spaces.md'})['errors'])

    def test_promoting_alternate_to_canonical_validates_body(self):
        self.write('templates/body with spaces.md', '# Missing metadata')
        self.assertTrue(lint.lint(self.root, {lint.CATALOG}, {'templates/body with spaces.md'},
                                  old_primary={'templates/former.md'})['errors'])

    def test_push_multi_commit_selection(self):
        base = self.git('rev-parse', 'HEAD')
        self.write('templates/first file.md', VALID)
        self.commit()
        self.write('templates/second.md', VALID)
        head = self.commit()
        self.assertEqual(lint.changed_files(self.root, base, head, 'push'),
                         {'templates/first file.md', 'templates/second.md'})

    def test_pr_selection_uses_merge_base(self):
        base = self.git('rev-parse', 'HEAD')
        self.git('checkout', '-qb', 'feature')
        self.write('templates/feature file.md', VALID)
        head = self.commit()
        self.git('checkout', '--detach', base)
        self.write('templates/base-only.md', VALID)
        target = self.commit()
        self.assertEqual(lint.changed_files(self.root, target, head, 'pull_request'), {'templates/feature file.md'})

    def test_real_b2b_and_generic_compatibility_pointers(self):
        manifest = json.loads((ROOT / 'meta/migration-waves/b2b.json').read_text())
        for asset in manifest['assets']:
            self.assertEqual(lint.pointer_errors(ROOT, asset['source'], (ROOT / asset['source']).read_text()), [])
        for path in ('domains/uncertainty/essential-templates/infrastructure/deployment-checklist-template.md',
                     'domains/uncertainty/industry-specializations/information-technology/infrastructure/infrastructure_assessment_template.md'):
            self.assertEqual(lint.pointer_errors(ROOT, path, (ROOT / path).read_text()), [])


class CatalogSelectionTests(unittest.TestCase):
    """Keep template cards, source metadata and visible selection notes aligned."""

    def check_selection(self, card, source):
        _, header, body = source.split('---', 2)
        fields = lint.yaml.load(header, Loader=lint.MetadataLoader)
        for facet in ('methodology', 'complexity'):
            self.assertEqual(fields[facet], card[facet])
        for line in body.splitlines():
            if line.startswith('Selection context:'):
                self.assertTrue(line.startswith(
                    f"Selection context: {card['domain'].capitalize()} domain; "
                    f"{card['methodology']} methodology; {card['complexity']} complexity."), line)

    def test_catalog_sources(self):
        records = json.loads((ROOT / 'templates/templates.json').read_text())['templates']
        self.assertTrue(records)
        for card in records:
            path = card.get('canonical_path') or card['path']
            with self.subTest(path=path):
                file = ROOT / path
                self.assertTrue(file.resolve().is_relative_to(ROOT))
                self.check_selection(card, lint.read_regular_bytes(file).decode('utf-8'))

    def test_stale_card_or_context_fails(self):
        card = dict(domain='delivery', methodology='universal', complexity='starter')
        example = VALID + 'Selection context: Delivery domain; universal methodology; starter complexity.\n'
        self.check_selection(card, example)
        for old, new in [('methodology: universal', 'methodology: traditional'),
                         ('complexity: starter', 'complexity: advanced'),
                         ('Delivery domain', 'Team domain'),
                         ('universal methodology', 'agile methodology'),
                         ('starter complexity', 'advanced complexity')]:
            with self.subTest(old=old), self.assertRaises(AssertionError):
                self.check_selection(card, example.replace(old, new))


if __name__ == '__main__':
    unittest.main()
