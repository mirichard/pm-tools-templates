"""Synthetic workflow tests. Never publish a branch, contact GitHub, or send email."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/status-reporting.yml").read_text()
REAL_GIT = shutil.which("git")


def script(name):
    lines = WORKFLOW.splitlines()
    index = lines.index("      - name: " + name)
    index = lines.index("        run: |", index) + 1
    block = []
    while index < len(lines) and (lines[index].startswith("          ") or not lines[index]):
        block.append(lines[index][10:])
        index += 1
    return "\n".join(block)


def run(script_text, cwd, **env):
    return subprocess.run(["bash", "-e", "-o", "pipefail", "-c", script_text],
                          cwd=cwd, env={**os.environ, **env}, text=True, capture_output=True)


def git(cwd, *args):
    return subprocess.check_output([REAL_GIT, *args], cwd=cwd, text=True, stderr=subprocess.DEVNULL).strip()


class WorkflowBoundaryTests(unittest.TestCase):
    def test_read_only_preview_and_separate_authorized_write_and_email(self):
        generation, tail = WORKFLOW.split("  authorize-publication:\n")
        authorization, tail = tail.split("  publish-status:\n")
        publication, email = tail.split("  monday-email:\n")
        self.assertIn("contents: read\n      issues: read", generation)
        self.assertNotIn("STATUS_REPORT_PR_TOKEN", generation)
        self.assertNotIn("contents: write", generation)
        self.assertIn("persist-credentials: false", generation)
        self.assertIn("ref: ${{ github.event.repository.default_branch }}", generation)
        self.assertIn("name: status-reporting-report-preview", generation)
        self.assertIn("contents: read", authorization)
        self.assertNotIn("secrets.", authorization)
        self.assertIn("needs: [status-reporting, authorize-publication]", publication)
        self.assertIn("contents: write\n      pull-requests: write", publication)
        self.assertIn("ref: ${{ needs.status-reporting.outputs.base_sha }}", publication)
        self.assertIn("STATUS_REPORT_PR_TOKEN", publication)
        self.assertNotIn("git push --force", publication)
        self.assertNotIn("STATUS_REPORT_PR_TOKEN", email)
        self.assertIn("needs: [status-reporting, authorize-publication, publish-status]", email)
        self.assertIn("env.EMAIL_CONFIGURED == 'true' && needs.publish-status.result == 'success'", email)
        self.assertIn("github.event.inputs.test_mode != 'false'", email)
        self.assertIn("name: status-reporting-email", email)

    def test_authorization_gate(self):
        with tempfile.TemporaryDirectory() as d:
            for event, mode, ref, branch, expected in (
                ("schedule", "", "refs/heads/main", "main", 0),
                ("workflow_dispatch", "false", "refs/heads/main", "main", 0),
                ("workflow_dispatch", "true", "refs/heads/main", "main", 2),
                ("workflow_dispatch", "", "refs/heads/main", "main", 2),
                ("workflow_dispatch", "false", "refs/heads/other", "main", 2),
                ("workflow_dispatch", "false", "refs/tags/main", "main", 2),
                ("pull_request", "false", "refs/heads/main", "main", 2),
                ("workflow_dispatch", "false", "refs/heads/", "", 2),
            ):
                result = run(script("Require explicit publication on the default branch"), d,
                             EVENT_NAME=event, TEST_MODE=mode, REQUESTED_REF=ref, DEFAULT_BRANCH=branch)
                self.assertEqual(result.returncode, expected, result.stderr)

    def test_generator_preserves_all_twelve_filter_combinations_and_isolates_output(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            repo = root / "repo"
            repo.mkdir()
            (repo / "scripts").mkdir()
            shutil.copy(ROOT / "scripts/status_report.py", repo / "scripts/status_report.py")
            git(repo, "init", "-b", "main")
            git(repo, "config", "user.email", "fixture@example.invalid")
            git(repo, "config", "user.name", "Fixture")
            git(repo, "add", ".")
            git(repo, "commit", "-m", "source")
            sha = git(repo, "rev-parse", "HEAD")
            bin_dir = root / "bin"
            bin_dir.mkdir()
            gh = bin_dir / "gh"
            gh.write_text('#!/bin/bash\nprintf \'%s\\n\' \'[[{"number":1,"title":"Fixture","state":"open","labels":[]}]]\'\n')
            gh.chmod(0o700)
            for report_type in ["weekly", "monthly", "sprint", "milestone"]:
                for methodology in ["agile", "traditional", "hybrid"]:
                    temp = root / (report_type + "-" + methodology)
                    temp.mkdir()
                    output = temp / "github-output"
                    result = run(script("Collect Project Metrics and Generate Report"), repo,
                                 PATH=str(bin_dir) + os.pathsep + os.environ["PATH"], REPORT_TYPE=report_type,
                                 METHODOLOGY=methodology, RUNNER_TEMP=str(temp), GITHUB_WORKSPACE=str(repo),
                                 GITHUB_REPOSITORY="fixture/repo", GITHUB_OUTPUT=str(output))
                    self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
                    values = dict(line.split("=", 1) for line in output.read_text().splitlines())
                    self.assertEqual(values["base_sha"], sha)
                    self.assertEqual(values["total_issues"], "1")
                    generated = temp / "status-report-output"
                    self.assertTrue((generated / values["report_file"]).is_file())
                    data = json.loads((generated / values["metrics_file"]).read_text())
                    self.assertEqual(data["report_type"], report_type)
                    self.assertEqual(data["methodology"], methodology)
                    self.assertEqual(len([p for p in generated.rglob("*") if p.is_file()]), 2)
            self.assertFalse((repo / "reports").exists())
            self.assertEqual(git(repo, "status", "--porcelain"), "")

    def test_commit_scope_and_rerun_failure_never_pushes_real_remote(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            repo = root / "repo"
            repo.mkdir()
            git(repo, "init", "-b", "main")
            git(repo, "config", "user.email", "fixture@example.invalid")
            git(repo, "config", "user.name", "Fixture")
            (repo / "unrelated").write_text("baseline")
            git(repo, "add", ".")
            git(repo, "commit", "-m", "source")
            base = git(repo, "rev-parse", "HEAD")
            artifact = root / "artifact"
            report = "reports/status/weekly-status-2026-12-22.md"
            metrics = "metrics/status-data/status-metrics-2026-12-22.json"
            for name, content in [(report, "fixture report"), (metrics, "{}")]:
                source = artifact / name
                source.parent.mkdir(parents=True)
                source.write_text(content)
            (artifact / "unrelated").write_text("do not commit")
            bin_dir = root / "bin"
            bin_dir.mkdir()
            mock = bin_dir / "git"
            mock.write_text('#!/bin/bash\nif [[ "$1" == push ]]; then printf "%s\\n" "$*" >> "$PUSH_LOG"; exit "${PUSH_RESULT:-0}"; fi\nexec "$REAL_GIT" "$@"\n')
            mock.chmod(0o700)
            log = root / "push-log"
            output = root / "github-output"
            env = dict(PATH=str(bin_dir) + os.pathsep + os.environ["PATH"], REAL_GIT=REAL_GIT,
                       PUSH_LOG=str(log), GITHUB_OUTPUT=str(output), REPORT_FILE=report, METRICS_FILE=metrics,
                       BASE_SHA=base, REPORT_DIR=str(artifact), REPORT_BRANCH="status-report-123", DEFAULT_BRANCH="main")
            publish = script("Commit only the generated report and metrics")
            result = run(publish, repo, **{**env, "BASE_SHA": "0" * 40})
            self.assertEqual(result.returncode, 2)
            self.assertFalse(log.exists())
            result = run(publish, repo, **{**env, "REPORT_FILE": "../unrelated"})
            self.assertEqual(result.returncode, 2)
            self.assertFalse(log.exists())
            hostile = artifact / report
            hostile.unlink()
            hostile.symlink_to(artifact / "unrelated")
            result = run(publish, repo, **env)
            self.assertEqual(result.returncode, 2)
            self.assertFalse(log.exists())
            hostile.unlink()
            hostile.write_text("fixture report")
            result = run(publish, repo, **env)
            self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
            self.assertEqual(git(repo, "rev-parse", "HEAD^"), base)
            self.assertEqual(set(git(repo, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD").splitlines()), {report, metrics})
            self.assertEqual(git(repo, "show", "HEAD:unrelated"), "baseline")
            self.assertEqual(log.read_text(), "push origin HEAD:refs/heads/status-report-123\n")
            git(repo, "reset", "--hard", base)
            result = run(publish, repo, **{**env, "PUSH_RESULT": "1"})
            self.assertEqual(result.returncode, 1)
            self.assertEqual(log.read_text().splitlines(), ["push origin HEAD:refs/heads/status-report-123"] * 2)


if __name__ == "__main__":
    unittest.main()
