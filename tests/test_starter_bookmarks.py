import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "starter_bookmarks", ROOT / "scripts/validate-starter-bookmarks.py"
)
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)


class StarterBookmarkTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.path = self.root / validator.DOCUMENT
        self.path.parent.mkdir(parents=True)
        self.correct = (ROOT / validator.DOCUMENT).read_text(encoding="utf-8")

    def check(self, text):
        self.path.write_text(text, encoding="utf-8")
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = validator.validate(self.root)
        return status, output.getvalue()

    def test_correct_document_and_unrelated_document(self):
        (self.root / "unrelated.md").write_text("# Unrelated\n", encoding="utf-8")
        status, output = self.check(self.correct)
        self.assertEqual(status, 0, output)

    def test_wrong_heading_fails_when_bookmark_exists(self):
        bookmark = '<a id="step-2-stakeholder-register-3-minutes"></a>\n'
        text = self.correct.replace(bookmark, "").replace(
            "### Step 1: Project Charter", bookmark + "### Step 1: Project Charter"
        )
        status, output = self.check(text)
        self.assertEqual(status, 1)
        self.assertIn("step-2-stakeholder-register-3-minutes", output)
        self.assertIn("### Step 2: Stakeholder Register (3 minutes)", output)
        self.assertIn("### Step 1: Project Charter (5 minutes)", output)

    def test_missing_and_duplicate_fail(self):
        anchor = '<a id="step-2-stakeholder-register-3-minutes"></a>'
        duplicate = '<span class="extra" id="step-2-stakeholder-register-3-minutes"></span>'
        for replacement, diagnostic in (("", "missing"), (anchor + "\n" + duplicate, "duplicate")):
            with self.subTest(diagnostic=diagnostic):
                status, output = self.check(self.correct.replace(anchor, replacement))
                self.assertEqual(status, 1)
                self.assertIn(diagnostic, output)
                self.assertIn("step-2-stakeholder-register-3-minutes", output)

    def test_missing_applicable_document_fails(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = validator.validate(self.root)
        self.assertEqual(status, 1)
        self.assertIn("cannot read applicable document", output.getvalue())


if __name__ == "__main__":
    unittest.main()
