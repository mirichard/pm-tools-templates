"""Deliberate drift must block Pages deployment before artifact upload."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from scripts.check_site_provenance import check, REPO


class ProvenanceTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.output = Path(directory.name)
        self.head = 'a' * 40
        self.other = 'b' * 40
        self.release = {'current': {'tag': 'v1.0.0'}, 'acceptedScope': 'sample', 'securityIssue': 11}
        self.html = (f'<footer class="container"><a href="{REPO}/tree/{self.head}">Site build {self.head[:12]}</a>'
                     f'<a href="{REPO}/releases/tag/v1.0.0">v1.0.0</a> for sample. '
                     f'<a href="{REPO}/issues/11">Security remediation record</a></footer>')
        for page in ['index.html', 'guides/index.html', 'favorites/index.html', 'templates/demo/index.html']:
            (self.output / page).parent.mkdir(parents=True, exist_ok=True)
            (self.output / page).write_text(self.html)
        self.search = self.output / 'search-index/meta.json'
        self.search.parent.mkdir()
        self.search.write_text(json.dumps({'revision': self.head, 'docs': [
            {'kind': 'guide', 'href': f'{REPO}/blob/{self.head}/README.md'}, {'kind': 'template', 'id': 'demo'}
        ]}))

    def test_matching_build(self):
        self.assertEqual(check(self.output, self.release, self.head, self.head), 4)

    def test_event_and_index_drift(self):
        with self.assertRaisesRegex(ValueError, 'CI event'):
            check(self.output, self.release, self.head, self.other)
        original = self.search.read_text()
        for text in [original.replace(self.head, self.other, 1), original.replace('/blob/' + self.head, '/blob/' + self.other)]:
            self.search.write_text(text)
            with self.assertRaisesRegex(ValueError, 'Search source'):
                check(self.output, self.release, self.head, self.head)

    def test_surface_drift(self):
        for value in [self.head, self.head[:12], 'v1.0.0', 'sample', 'issues/11', 'Security remediation record']:
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'templates/demo'):
                (self.output / 'templates/demo/index.html').write_text(self.html.replace(value, 'wrong'))
                check(self.output, self.release, self.head, self.head)
