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
