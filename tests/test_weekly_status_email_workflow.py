"""Synthetic status/email generation and delivery authorization; never contact SMTP."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/weekly-status-email.yml").read_text()


def step(name):
    lines = WORKFLOW.splitlines()
    index = lines.index("      - name: " + name)
    index = lines.index("        run: |", index) + 1
    block = []
    while index < len(lines) and (lines[index].startswith("          ") or not lines[index]):
        block.append(lines[index][10:])
        index += 1
    return "\n".join(block)


def shell(code, cwd, **env):
    return subprocess.run(["bash", "-e", "-o", "pipefail", "-c", code], cwd=cwd,
                          env={**os.environ, **env}, text=True, capture_output=True)


class WeeklyStatusWorkflowTests(unittest.TestCase):
    def test_manual_inputs_and_schedule_preserved_with_separate_authorized_email(self):
        self.assertIn("cron: '0 16 * * 5'", WORKFLOW)
        self.assertIn("cron: '0 7 * * 1'", WORKFLOW)
        self.assertIn("test_mode:", WORKFLOW)
        self.assertIn("default: true", WORKFLOW)
        for mode in ["weekly", "monthly", "sprint", "milestone", "agile", "traditional", "hybrid"]:
            self.assertIn("          - " + mode, WORKFLOW)
        report, tail = WORKFLOW.split("  generate-email:\n")
        email, tail = tail.split("  authorize-email:\n")
        gate, send = tail.split("  send-email:\n")
        for job in [report, email, gate]:
            self.assertNotIn("EMAIL_PASSWORD", job)
            self.assertNotIn("EMAIL_USERNAME", job)
            self.assertNotIn("contents: write", job)
            self.assertNotIn("action-send-mail", job)
        self.assertIn("persist-credentials: false", report)
        self.assertIn("name: weekly-status-email-report", report)
        self.assertIn("retention-days: 90", report)
        self.assertIn("name: weekly-status-email-email-preview", email)
        self.assertIn("retention-days: 7", email)
        self.assertIn("needs: [generate-email, authorize-email]", send)
        self.assertIn("github.ref == format('refs/heads/{0}', github.event.repository.default_branch)", send)
        self.assertIn("github.event.inputs.test_mode == 'false'", send)
        self.assertIn("name: weekly-status-email-email-preview", send)
        self.assertIn("password: ${{ secrets.EMAIL_PASSWORD }}", send)
        self.assertNotIn("actions/checkout", send)
        self.assertNotIn("git push", WORKFLOW)

    def test_report_generation_uses_complete_inventory_and_preserves_filter_combinations(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            gh = root / "gh"
            pages = [[{"number": i, "title": f"Issue {i}", "state": "open", "labels": []} for i in range(1, 41)],
                     [{"number": 41, "title": "Closed", "state": "closed",
                       "closed_at": "2026-01-01T00:00:00Z", "labels": []},
                      {"number": 42, "title": "PR", "state": "open", "pull_request": {}, "labels": []}]]
            (root / "snapshot.json").write_text(json.dumps(pages))
            gh.write_text('#!/bin/bash\nset -eu\n[[ "$*" == *"--paginate --slurp"* ]]\ncat "$SNAPSHOT"\n')
            gh.chmod(0o700)
            env = dict(PATH=str(root) + os.pathsep + os.environ["PATH"], SNAPSHOT=str(root / "snapshot.json"),
                       GITHUB_REPOSITORY="fixture/repo", GITHUB_WORKSPACE=str(ROOT))
            for report_type in ["weekly", "monthly", "sprint", "milestone"]:
                for methodology in ["agile", "traditional", "hybrid"]:
                    work = root / (report_type + "-" + methodology)
                    work.mkdir()
                    output = work / "outputs"
                    result = shell(step("Generate reconciled status inventory"), root, **env,
                                   REPORT_TYPE=report_type, METHODOLOGY=methodology,
                                   RUNNER_TEMP=str(work), GITHUB_OUTPUT=str(output))
                    self.assertEqual(result.returncode, 0, result.stderr)
                    values = dict(line.split("=", 1) for line in output.read_text().splitlines())
                    self.assertEqual(values["total_issues"], "41")
                    self.assertEqual(values["open_issues"], "40")
                    self.assertEqual(values["closed_issues"], "1")
                    self.assertEqual(values["completion_rate"], "2")
                    output_dir = work / "weekly-status-report"
                    report = (output_dir / values["report_file"]).read_text()
                    self.assertIn("not sprint/release completion", report)
                    data = json.loads(next((output_dir / "metrics/status-data").glob("*.json")).read_text())
                    self.assertEqual(data["report_type"], report_type)
                    self.assertEqual(data["methodology"], methodology)
                    self.assertEqual(data["health_indicators"]["overall_health"], "not_assessed")
            bad = root / "bad"
            bad.mkdir()
            result = shell(step("Generate reconciled status inventory"), root, **env,
                           REPORT_TYPE="../../outside", METHODOLOGY="agile", RUNNER_TEMP=str(bad),
                           GITHUB_OUTPUT=str(bad / "outputs"))
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(list(bad.rglob("*.md")))

    def test_actual_email_html_interpolates_validated_metrics_and_rejects_invalid(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "outputs"
            env = dict(RUNNER_TEMP=str(root), GITHUB_OUTPUT=str(output), COMPLETION_RATE="42",
                       STRATEGIC_PROGRESS="67", HIGH_PRIORITY="8", CRITICAL_RISKS="3")
            result = shell(step("Generate Email Content"), root, **env)
            self.assertEqual(result.returncode, 0, result.stderr)
            artifact = root / "weekly-status-email/status-email.html"
            html = artifact.read_text()
            self.assertIn(">42%</div>", html)
            self.assertIn(">67%</div>", html)
            self.assertIn(">8</div>", html)
            self.assertIn(">3</div>", html)
            self.assertNotIn("${COMPLETION_RATE}", html)
            self.assertNotIn("$(date", html)
            self.assertNotIn("Maintain zero critical risks", html)
            self.assertIn("subject=Weekly Project Status - ", output.read_text())
            artifact.unlink()
            for key, value in [("HIGH_PRIORITY", '<img src=x onerror="bad">'),
                               ("COMPLETION_RATE", "101"), ("CRITICAL_RISKS", "-1")]:
                result = shell(step("Generate Email Content"), root, **{**env, key: value})
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(artifact.exists())

    def test_delivery_gate_rejects_preview_and_non_default_refs(self):
        with tempfile.TemporaryDirectory() as directory:
            for event, mode, ref, branch, expected in [
                ("schedule", "", "refs/heads/main", "main", 0),
                ("workflow_dispatch", "false", "refs/heads/main", "main", 0),
                ("workflow_dispatch", "true", "refs/heads/main", "main", 2),
                ("workflow_dispatch", "", "refs/heads/main", "main", 2),
                ("workflow_dispatch", "false", "refs/heads/feature", "main", 2),
                ("workflow_dispatch", "false", "refs/tags/main", "main", 2),
                ("workflow_dispatch", "false", "refs/heads/", "", 2),
                ("pull_request", "false", "refs/heads/main", "main", 2),
            ]:
                result = shell(step("Require explicit delivery on the default branch"), directory,
                               EVENT_NAME=event, TEST_MODE=mode, REQUESTED_REF=ref, DEFAULT_BRANCH=branch)
                self.assertEqual(result.returncode, expected, result.stderr)


if __name__ == "__main__":
    unittest.main()
