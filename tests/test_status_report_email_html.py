"""Render the actual email-generation shell using hostile local JSON and no live mail."""
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/status-reporting.yml").read_text()


class ParsedEmail(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.text = []

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def handle_data(self, data):
        self.text.append(data)


def email_script(workflow=WORKFLOW):
    lines = workflow.splitlines()
    i = lines.index("      - name: 📧 Generate Email Content")
    i = lines.index("        run: |", i) + 1
    block = []
    while i < len(lines) and (lines[i].startswith("          ") or not lines[i]):
        block.append(lines[i][10:])
        i += 1
    result = "\n".join(block)
    for key, value in {
        "needs.publish-status.result": "skipped", "github.repository": "fixture/repo",
        "env.REPORT_BRANCH": "main", "needs.status-reporting.outputs.report_file": "reports/status/weekly-status-2026-12-22.md",
        "github.run_id": "123",
    }.items():
        result = result.replace("${{ " + key + " }}", value)
    return result


def fixture():
    issues = [{
        "number": 42, "title": '<img src=x onerror="bad"> & "title"',
        "created_at": "2026-12-21T00:00:00Z",
        "milestone": '<a href="https://invalid.example">milestone &</a>',
        "due_date": "2026-12-30T00:00:00Z",
        "assignee": '<script>assignee</script>',
        "labels": ['high-priority', 'bug', 'feature', '" onmouseover="bad', '<img src=x> & custom'],
    }]
    milestones = {"data": {"repository": {"milestones": {"nodes": [{
        "title": '<iframe src="https://invalid.example">milestone</iframe>',
        "dueOn": "2026-12-30T00:00:00Z", "progressPercentage": 25.5,
        "closed": {"totalCount": 1}, "total": {"totalCount": 4},
    }]}}}}
    return issues, milestones


def render(issues, milestones, *, workflow=WORKFLOW, **extra):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / "issues.json").write_text(json.dumps(issues))
        (root / "milestones.json").write_text(json.dumps(milestones))
        gh = root / "gh"
        gh.write_text('#!/bin/bash\nset -eu\ncase "$1" in issue) cat "$FIXTURE_DIR/issues.json";; api) cat "$FIXTURE_DIR/milestones.json";; *) exit 2;; esac\n')
        gh.chmod(0o700)
        env = {
            **os.environ, "PATH": str(root) + os.pathsep + os.environ["PATH"],
            "FIXTURE_DIR": str(root), "GITHUB_WORKSPACE": str(ROOT), "GITHUB_REPOSITORY": "fixture/repo",
            "GITHUB_REPOSITORY_OWNER": "fixture", "COMPLETION_RATE": "50", "STRATEGIC_PROGRESS": "25",
            "HIGH_PRIORITY": "1", "CRITICAL_RISKS": "0", **extra,
        }
        result = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", email_script(workflow)],
                                cwd=root, env=env, text=True, capture_output=True)
        html = root / "email/monday-status.html"
        return result, html.read_text() if html.is_file() else None


class EmailHtmlTests(unittest.TestCase):
    def test_hostile_fields_are_text_not_markup_and_classes_are_fixed(self):
        issues, milestones = fixture()
        result, html = render(issues, milestones)
        self.assertEqual(result.returncode, 0, result.stderr)
        parsed = ParsedEmail()
        parsed.feed(html)
        tags = [tag for tag, attrs in parsed.tags]
        self.assertNotIn("img", tags)
        self.assertNotIn("script", tags)
        self.assertNotIn("iframe", tags)
        self.assertNotIn("https://invalid.example", [attrs.get("href") for tag, attrs in parsed.tags])
        self.assertTrue(all(not any(key.startswith("on") for key in attrs) for tag, attrs in parsed.tags))
        label_classes = [attrs["class"] for tag, attrs in parsed.tags if tag == "span" and attrs.get("class", "").startswith("label")]
        self.assertEqual(label_classes, ["label label-high", "label label-bug", "label label-feature", "label", "label"])
        visible = "\n".join(parsed.text)
        self.assertIn(issues[0]["title"], visible)
        self.assertIn(issues[0]["milestone"], visible)
        self.assertIn(issues[0]["assignee"], visible)
        self.assertIn(issues[0]["labels"][3].upper(), visible)
        self.assertIn(milestones["data"]["repository"]["milestones"]["nodes"][0]["title"], visible)
        self.assertIn('style="width: 25.5%"', html)
        self.assertIn("1/4 issues completed (25%)", visible)
        self.assertIn('href="https://github.com/fixture/repo/actions/runs/123"', html)

    def test_invalid_progress_or_counts_fail_before_email_artifact(self):
        for value in ['0%; background: url(https://invalid.example)', -1, 101, None]:
            issues, milestones = fixture()
            milestones["data"]["repository"]["milestones"]["nodes"][0]["progressPercentage"] = value
            result, html = render(issues, milestones)
            self.assertNotEqual(result.returncode, 0, repr(value))
            self.assertIsNone(html)
        issues, milestones = fixture()
        milestones["data"]["repository"]["milestones"]["nodes"][0]["closed"]["totalCount"] = 5
        result, html = render(issues, milestones)
        self.assertNotEqual(result.returncode, 0)
        self.assertIsNone(html)
        issues, milestones = fixture()
        issues[0]["number"] = '<img src=x>'
        result, html = render(issues, milestones)
        self.assertNotEqual(result.returncode, 0)
        self.assertIsNone(html)

    def test_invalid_report_numeric_output_is_not_interpolated(self):
        issues, milestones = fixture()
        for key, value in [("HIGH_PRIORITY", '<img src=x>'), ("COMPLETION_RATE", "101"),
                           ("CRITICAL_RISKS", "-1"), ("STRATEGIC_PROGRESS", "25;bad")]:
            result, html = render(issues, milestones, **{key: value})
            self.assertNotEqual(result.returncode, 0)
            self.assertIsNone(html)

    def test_empty_populations_render_truthful_message(self):
        result, html = render([], {"data": {"repository": {"milestones": {"nodes": []}}}})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("No active milestones with recorded due dates.", html)
        self.assertIn("No high-priority issues.", html)


if __name__ == "__main__":
    unittest.main()
