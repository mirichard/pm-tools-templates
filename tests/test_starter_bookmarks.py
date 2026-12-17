import contextlib
import importlib.util
import io
from pathlib import Path
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "starter_bookmarks", ROOT / "scripts/validate-starter-bookmarks.py"
)
validator = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = validator  # dataclass introspection of dynamically loaded module
SPEC.loader.exec_module(validator)


class StarterBookmarkTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.path = self.root / validator.DOCUMENT
        self.path.parent.mkdir(parents=True)
        self.correct = (ROOT / validator.DOCUMENT).read_text(encoding="utf-8")
        self.bookmark = "step-2-stakeholder-register-3-minutes"
        self.heading = validator.BOOKMARKS[self.bookmark]
        self.anchor = f'<a id="{self.bookmark}"></a>'
        self.pair = f"{self.anchor}\n{self.heading}"

    def check(self, text):
        self.path.write_text(text, encoding="utf-8")
        return self.validate()

    def validate(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = validator.validate(self.root)
        return status, output.getvalue()

    def assert_failure(self, text, bookmark, diagnostic):
        status, output = self.check(text)
        self.assertEqual(status, 1, output)
        lines = [line for line in output.splitlines()
                 if f"bookmark {bookmark!r};" in line]
        self.assertEqual(len(lines), 1, output)
        self.assertIn(str(validator.DOCUMENT), lines[0])
        self.assertIn(validator.BOOKMARKS[bookmark], lines[0])
        self.assertIn(diagnostic, lines[0])

    def assert_pass(self, text):
        status, output = self.check(text)
        self.assertEqual(status, 0, output)
        self.assertIn(f"validated {len(validator.BOOKMARKS)} rendered bookmark destinations", output)

    def test_correct_document_and_unrelated_document(self):
        (self.root / "unrelated.md").write_text(self.correct + "\n" + self.anchor, encoding="utf-8")
        self.assert_pass(self.correct)

    def test_wrong_heading_fails_when_bookmark_exists(self):
        text = self.correct.replace(self.anchor + "\n", "").replace(
            "### Step 1: Project Charter (5 minutes)",
            self.anchor + "\n### Step 1: Project Charter (5 minutes)",
        )
        # Put the wrong anchor immediately before a wrong heading in its own block.
        text = text.replace(self.anchor + "\n### Step 1", "\n" + self.anchor + "\n### Step 1")
        self.assert_failure(text, self.bookmark, "### Step 1: Project Charter (5 minutes)")

    def test_every_target_missing_fails(self):
        for bookmark in validator.BOOKMARKS:
            with self.subTest(bookmark=bookmark):
                anchor = f'<a id="{bookmark}"></a>'
                self.assertIn(anchor, self.correct)
                self.assert_failure(self.correct.replace(anchor, ""), bookmark, "missing")

    def test_duplicate_visible_ids_fail_including_non_anchor_elements(self):
        for duplicate in (
            self.anchor,
            f'<span class="extra" id="{self.bookmark}"></span>',
            f"<span ID={self.bookmark}></span>",
            f"<a id='{self.bookmark}'></a>",
        ):
            with self.subTest(duplicate=duplicate):
                self.assert_failure(self.correct + "\n\n" + duplicate, self.bookmark, "duplicate")

    def test_missing_applicable_document_fails(self):
        status, output = self.validate()
        self.assertEqual(status, 1)
        self.assertIn("cannot read applicable document", output)

    def test_hidden_pairs_are_not_rendered_destinations(self):
        for wrapper in ("<!--\n{}\n-->", "```md\n{}\n```", "~~~~markdown\n{}\n~~~~"):
            with self.subTest(wrapper=wrapper):
                self.assert_failure(self.correct.replace(self.pair, wrapper.format(self.pair)),
                                    self.bookmark, "missing")

    def test_hidden_anchor_with_visible_heading_fails(self):
        self.assert_failure(self.correct.replace(self.anchor, f"<!-- {self.anchor} -->"),
                            self.bookmark, "missing")

    def test_visible_anchor_with_hidden_heading_fails(self):
        for wrapper in ("<!-- {} -->", "```md\n{}\n```", "~~~\n{}\n~~~"):
            with self.subTest(wrapper=wrapper):
                replacement = self.anchor + "\n\n" + wrapper.format(self.heading)
                self.assert_failure(self.correct.replace(self.pair, replacement),
                                    self.bookmark, "next rendered content")

    def test_hidden_copies_do_not_cause_false_duplicate(self):
        self.assert_pass(self.correct + "\n\n" + "\n\n".join([
            f"<!--\n{self.pair}\n-->",
            f"```md\n{self.pair}\n```",
            f"~~~~md\n{self.pair}\n~~~~",
            "\n".join("    " + line for line in self.pair.splitlines()),
            f"`{self.anchor}`",
        ]))

    def test_indented_and_inline_code_cannot_supply_anchor(self):
        for replacement in ("    " + self.anchor, f"`{self.anchor}`"):
            with self.subTest(replacement=replacement):
                # Use the start of the document, outside list continuation.
                text = replacement + "\n\n" + self.correct.replace(self.anchor, "")
                self.assert_failure(text, self.bookmark, "missing")

    def test_id_values_are_case_sensitive(self):
        uppercase = self.anchor.replace(self.bookmark, self.bookmark.upper())
        self.assert_failure(self.correct.replace(self.anchor, uppercase), self.bookmark, "missing")
        self.assert_pass(self.correct + "\n\n" + uppercase)

    def test_quoted_unquoted_and_attribute_name_case(self):
        for alternative in (f"<a ID={self.bookmark}></a>", f"<a id='{self.bookmark}'></a>"):
            with self.subTest(alternative=alternative):
                self.assert_pass(self.correct.replace(self.anchor, alternative))

    def test_nonempty_or_non_anchor_element_fails(self):
        for replacement in (f'<a id="{self.bookmark}">extra</a>',
                            f'<span id="{self.bookmark}"></span>',
                            f'<a id="{self.bookmark}" />'):
            with self.subTest(replacement=replacement):
                self.assert_failure(self.correct.replace(self.anchor, replacement),
                                    self.bookmark, "not an empty anchor element")

    def test_hidden_attribute_on_anchor_or_heading_fails(self):
        self.assert_failure(self.correct.replace(self.anchor, self.anchor.replace("></a>", " hidden></a>")),
                            self.bookmark, "hidden attribute")
        self.assert_failure(self.correct.replace(self.heading, "<h3 hidden>Step 2: Stakeholder Register (3 minutes)</h3>"),
                            self.bookmark, "hidden attribute")

    def test_intervening_rendered_content_fails(self):
        self.assert_failure(self.correct.replace(self.pair, self.anchor + "\n\nOther text\n\n" + self.heading),
                            self.bookmark, "Other text")

    def test_anchor_embedded_in_list_is_not_at_heading(self):
        text = self.correct.replace(self.anchor + "\n", "").replace(
            "3. Get stakeholder approval on the charter\n",
            "3. Get stakeholder approval on the charter\n" + self.anchor + "\n",
        )
        self.assert_failure(text, self.bookmark, "inside <li>")

    def test_wrong_heading_level_fails(self):
        self.assert_failure(self.correct.replace(self.heading, "#" + self.heading),
                            self.bookmark, "#### Step 2")


if __name__ == "__main__":
    unittest.main()
