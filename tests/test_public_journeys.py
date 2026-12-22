from pathlib import Path
import json
import runpy
import tempfile
import unittest

resolve = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/check-public-journeys.py'))['resolve']


class PublicJourneys(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.source = self.root / 'README.md'
        self.source.write_text('# First steps\n')
        (self.root / 'kit').mkdir()

    def test_valid(self):
        self.assertEqual(resolve(self.root, self.source, 'README.md#first-steps'), self.source)
        self.assertEqual(resolve(self.root, self.source, 'kit/'), self.root / 'kit')

    def test_missing_path(self):
        with self.assertRaisesRegex(ValueError, 'missing or out of bounds'):
            resolve(self.root, self.source, 'absent.md')

    def test_missing_fragment(self):
        with self.assertRaisesRegex(ValueError, 'missing fragment'):
            resolve(self.root, self.source, 'README.md#absent')

    def test_incorrect_case(self):
        for href in ('readme.md', '#First-steps'):
            with self.assertRaises(ValueError):
                resolve(self.root, self.source, href)

    def test_historic_github_unicode_bookmarks(self):
        # Template guide emoji headings retained a selector or joiner in GitHub's
        # original URL. An ASCII-only replacement silently breaks bookmarks.
        root = Path(__file__).resolve().parents[1]
        replacements = json.loads((root / 'tests/public-route-map.json').read_text())
        for href in (
            'NAVIGATION_GUIDE.md#%EF%B8%8F-repository-navigation-guide',
            'examples/README.md#%EF%B8%8F-template-implementation-examples',
            'quick-start-kits/README.md#%E2%80%8D-first-time-pm-starter-kit',
            'quick-start-kits/README.md#%EF%B8%8F-customization--integration',
        ):
            with self.subTest(href=href):
                self.assertEqual(replacements[href], href)
                self.assertEqual(resolve(root, root / 'README.md', href),
                                 root / href.partition('#')[0])


class EditablePrompts(unittest.TestCase):
    def test_fill_in_labels_render_instead_of_becoming_link_definitions(self):
        from markdown_it import MarkdownIt
        import re

        root = Path(__file__).resolve().parents[1]
        kit = root / 'quick-start-kits/first-time-pm-starter'
        catalog = json.loads((root / 'templates/templates.json').read_text(encoding='utf-8'))
        files = [root / (t.get('canonical_path') or t['path']) for t in catalog['templates']]
        files.extend(kit.glob('*.md'))
        parser = MarkdownIt('commonmark').enable('table')
        expected = {
            'project-charter-simple.md': [f'[Milestone {n}]: [Date]' for n in range(1, 4)]
                                         + ['[Category]: $[Amount]'] * 3,
            'user-story-template.md': [f'[Dependency {n}]: [Description]' for n in (1, 2)]
                                      + [f'[Question {n}]: [Answer/Status]' for n in (1, 2)],
        }
        self.assertIn('<li></li>', parser.render('- [Question 1]: [Answer/Status]'))
        for path in files:
            with self.subTest(path=path):
                text = path.read_text(encoding='utf-8')
                env = {}
                html = parser.render(text, env)
                lines = text.splitlines()
                for ref in env.get('references', {}).values():
                    self.assertNotRegex(lines[ref['map'][0]], r'^\s*(?:[-*+]|\d+[.)])\s+\[')
                if path.name in expected:
                    rendered = re.sub('<[^>]+>', '', html)
                    prompts = expected.pop(path.name)
                    for prompt in set(prompts):
                        self.assertEqual(rendered.count(prompt), prompts.count(prompt), prompt)
        self.assertFalse(expected, 'Missing template with required prompts')


class NavigationGraph(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        (self.root / 'README.md').write_text('[Toolkit](kit/)')
        (self.root / 'kit').mkdir()
        (self.root / 'kit/README.md').write_text('<a href="Guide%20One.md#next">Choose</a>')
        (self.root / 'kit/Guide One.md').write_text('# Next\n\n[Root](../README.md)')
        (self.root / 'templates').mkdir()
        (self.root / 'templates/index.html').write_text('<h1>Legacy</h1>')
        self.graph = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                                        'scripts/check-public-journeys.py'))['graph']

    def scan(self):
        return self.graph(self.root, ['README.md'])

    def test_closed_cycle_html_and_encoded_name(self):
        pages, rows, errors = self.scan()
        self.assertEqual(errors, [])
        self.assertEqual(len(pages), 3)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1]['target'], 'kit/Guide One.md')

    def reject(self, source, text, reason):
        (self.root / source).write_text(text)
        errors = self.scan()[2]
        self.assertEqual(len(errors), 1)
        self.assertIn(source, errors[0])
        self.assertIn(reason, errors[0])

    def test_nonexistent_path(self):
        self.reject('README.md', '[Plan](missing.md)', 'missing or out of bounds')

    def test_case(self):
        self.reject('README.md', '[Plan](Kit/README.md)', 'missing or out of bounds')

    def test_anchor(self):
        self.reject('kit/README.md', '[Plan](Guide%20One.md#wrong)', 'missing fragment')

    def test_second_level(self):
        self.reject('kit/Guide One.md', '# Next\n\n[Plan](deeper.md)', 'missing or out of bounds')

    def test_github_absolute(self):
        self.reject('README.md', '[Plan](https://github.com/mirichard/pm-tools-templates/blob/main/missing.md)',
                    'missing or out of bounds')

    def test_github_wrong_branch(self):
        self.reject('README.md', '[Plan](https://github.com/mirichard/pm-tools-templates/blob/maim/root.md)',
                    'unrecognized repository revision')

    def test_missing_kit_artifact(self):
        (self.root / 'kit/Guide One.md').unlink()
        errors = self.scan()[2]
        self.assertEqual(len(errors), 1)
        self.assertIn('kit/README.md', errors[0])
        self.assertIn('missing or out of bounds', errors[0])

    def test_placeholder_instead_of_guidance(self):
        self.reject('kit/README.md', '# Placeholder directory', 'placeholder instead of usable guidance')

    def test_stale_browser(self):
        self.reject('kit/README.md', '[Interactive browser](../templates/index.html)', 'legacy source')

    def test_built_fragment(self):
        dist = self.root / 'docs/site/dist'
        (self.root / 'templates/templates.json').write_text('{"templates":[]}')
        for name in ('guides', 'favorites'):
            (dist / name).mkdir(parents=True)
            (dist / name / 'index.html').write_text('<a href="/pm-tools-templates/">Browse</a>' * 8)
        (dist / 'index.html').write_text('<a href="/pm-tools-templates/guides/#missing">Choose</a>')
        errors = self.graph(self.root, ['README.md'], built=True)[2]
        self.assertEqual(len(errors), 1)
        self.assertIn('missing fragment', errors[0])
        with (dist / 'guides/index.html').open('a') as guide:
            guide.write('<h1 id="missing">Choose</h1>')
        self.assertEqual(self.graph(self.root, ['README.md'], built=True)[2], [])
