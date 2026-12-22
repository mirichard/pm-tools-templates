"""Exercise the documented Office routes from empty output directories."""
import runpy
import subprocess
from io import BytesIO
import sys
import tempfile
import unittest
from pathlib import Path
from defusedxml import ElementTree
from defusedxml.common import DTDForbidden
from zipfile import ZipFile

from openpyxl import load_workbook


ROOT = Path(__file__).resolve().parents[1]
RISK = ROOT / 'quick-start-kits/first-time-pm-starter/risk-register-simple.md'


class StarterExports(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / 'drafts'

    def export(self, script, *args, collision=False):
        result = subprocess.run(
            [sys.executable, ROOT / 'scripts' / ('export-starter-' + script + '.py'), *args],
            cwd=ROOT, capture_output=True, text=True, check=False
        )
        if collision:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('Already exists', result.stderr)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_word_layout_refuses_document_type_declarations(self):
        layout = runpy.run_path(str(ROOT / 'scripts/export-starter-word.py'))['page_layout']
        data = BytesIO()
        with ZipFile(data, 'w') as archive:
            archive.writestr('word/document.xml', '<!DOCTYPE example><example/>')
        with self.assertRaises(DTDForbidden):
            layout(data.getvalue(), False)

    def test_independent_word_routes(self):
        for name in ['charter', 'status']:
            folder = self.folder / name
            self.export('word', folder, name)
            with ZipFile(folder / (name + '.docx')) as archive:
                xml = ElementTree.fromstring(archive.read('word/document.xml'))
                self.assertTrue(xml.findall('.//{*}tbl'))
                self.assertTrue(xml.findall('.//{*}cantSplit'))
                self.assertIn('Heading1', archive.read('word/document.xml').decode())
                self.assertNotIn('Target="../', archive.read('word/_rels/document.xml.rels').decode())

    def test_spreadsheet_first_then_both_word_documents(self):
        target = self.folder / 'risks.xlsx'
        self.export('risk', RISK, target)
        table = RISK.read_text(encoding='utf-8').split('## Risk Register Table', 1)[1]
        rows = []
        for line in table.splitlines():
            if line.startswith('|'):
                rows.append(tuple(field.strip() or None for field in line[1:-1].split('|')))
            elif rows:
                break
        book = load_workbook(target)
        self.assertEqual(list(book.active.values), [rows[0], *rows[2:]])
        book.close()
        self.export('word', self.folder)
        paths = [target, self.folder / 'status.docx', self.folder / 'charter.docx']
        for path in paths:
            self.assertTrue(path.is_file())
            path.write_bytes(b'Edited copy')
        self.export('word', self.folder, collision=True)
        self.export('risk', RISK, target, collision=True)
        for path in paths:
            self.assertEqual(path.read_bytes(), b'Edited copy')
        paths[-1].unlink()
        self.export('word', self.folder, collision=True)
        self.assertFalse(paths[-1].exists())


if __name__ == '__main__':
    unittest.main()
