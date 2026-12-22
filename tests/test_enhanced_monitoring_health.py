"""Deterministic health/inventory fixtures and workflow shell checks; no live alerts."""
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/enhanced-monitoring-dashboard.yml").read_text()
SPEC = importlib.util.spec_from_file_location("workflow_health", ROOT / "scripts/workflow_health.py")
health = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(health)
START = datetime(2026, 12, 15, tzinfo=timezone.utc)
END = datetime(2026, 12, 22, tzinfo=timezone.utc)


def run_fixture(ident, conclusion="success", status="completed", name="security test", start="2026-12-18T11:00:00Z", updated="2026-12-18T11:02:00Z"):
    return {"id": ident, "name": name, "path": ".github/workflows/sample.yml",
            "created_at": "2026-12-18T10:50:00Z", "status": status, "conclusion": conclusion,
            "run_started_at": start, "updated_at": updated}


def analyze(rows, total=None):
    return health.analyze([{"total_count": len(rows) if total is None else total, "workflow_runs": rows}], START, END)


def step(name):
    lines = WORKFLOW.splitlines()
    i = lines.index("      - name: " + name)
    i = lines.index("        run: |", i) + 1
    block = []
    while i < len(lines) and (lines[i].startswith("          ") or not lines[i]):
        block.append(lines[i][10:])
        i += 1
    return "\n".join(block)


def shell(code, cwd, **env):
    return subprocess.run(["bash", "-e", "-o", "pipefail", "-c", code], cwd=cwd,
                          env={**os.environ, **env}, text=True, capture_output=True)


class MonitoringHealthTests(unittest.TestCase):
    def test_empty_and_only_unscored_outcomes_never_alert_or_infer_health(self):
        for rows in [[], [run_fixture(1, None, "in_progress"), run_fixture(2, "cancelled"),
                          run_fixture(3, "neutral"), run_fixture(4, "skipped")]]:
            data = analyze(rows)
            self.assertTrue(data["coverage_complete"])
            self.assertIsNone(data["overall_health"])
            self.assertEqual(data["status"], "unavailable")
            self.assertFalse(data["alert_needed"])
            self.assertEqual(data["failed_runs"], 0)
            self.assertIn("No completed", " ".join(data["coverage_notes"]))
            self.assertIn("no health alert emitted and no healthy status inferred", health.render(data, health.performance(data), "quick", "fixture/repo"))

    def test_unique_category_pending_and_excluded_outcome_denominator(self):
        rows = [run_fixture(1, "success", name="security test build"),
                run_fixture(2, "failure", name="quality test"),
                run_fixture(3, None, "queued"), run_fixture(4, "cancelled"),
                run_fixture(5, "neutral"), run_fixture(6, "skipped")]
        data = analyze(rows)
        self.assertEqual(data["total_runs"], 6)
        self.assertEqual(data["scored_runs"], 2)
        self.assertEqual(data["successful_runs"], 1)
        self.assertEqual(data["failed_runs"], 1)
        self.assertEqual(data["pending_runs"], 1)
        self.assertEqual(data["success_rate"], 50)
        self.assertEqual(set(data["category_details"]), {"security", "quality"})
        self.assertEqual(sum(row["total_runs"] for row in data["category_details"].values()), 2)
        self.assertAlmostEqual(data["overall_health"], 54.55)
        self.assertFalse(data["alert_needed"])

    def test_complete_critical_population_alerts_but_partial_population_does_not(self):
        rows = [run_fixture(1, "failure"), run_fixture(2, "timed_out")]
        full = analyze(rows)
        self.assertTrue(full["coverage_complete"])
        self.assertEqual(full["status"], "critical")
        self.assertEqual(full["overall_health"], 0)
        self.assertTrue(full["alert_needed"])
        for partial in [
            analyze(rows, total=3), analyze(rows, total=1001),
            analyze([rows[0], rows[0]], total=2),
            health.analyze([{"total_count": 2, "workflow_runs": [rows[0]]},
                            {"total_count": 3, "workflow_runs": [rows[1]]}], START, END),
            analyze([run_fixture(1, "unknown")]),
        ]:
            self.assertFalse(partial["coverage_complete"])
            self.assertEqual(partial["status"], "unavailable")
            self.assertIsNone(partial["overall_health"])
            self.assertFalse(partial["alert_needed"])
        outside = run_fixture(3, "failure")
        outside["created_at"] = "2026-12-14T00:00:00Z"
        self.assertFalse(analyze([outside])["alert_needed"])

    def test_exact_search_cap_is_not_treated_as_proof_of_complete_population(self):
        pages = [{"total_count": 1000,
                  "workflow_runs": [run_fixture(i + 1, "failure") for i in range(offset, offset + 100)]}
                 for offset in range(0, 1000, 100)]
        data = health.analyze(pages, START, END)
        self.assertEqual(data["total_runs"], 1000)
        self.assertFalse(data["coverage_complete"])
        self.assertFalse(data["alert_needed"])
        self.assertIsNone(data["overall_health"])

    def test_reconciled_multiple_pages_and_real_optional_runtime(self):
        rows = [run_fixture(1, start="2026-12-18T11:00:00Z", updated="2026-12-18T11:20:00Z"),
                run_fixture(2, start=None, updated=None),
                run_fixture(3, name="other work", start="2026-12-18T11:00:00Z", updated="2026-12-18T11:04:00Z")]
        data = health.analyze([{"total_count": 3, "workflow_runs": rows[:2]},
                               {"total_count": 3, "workflow_runs": rows[2:]}], START, END)
        self.assertTrue(data["coverage_complete"])
        self.assertEqual(data["duration_observations"], 2)
        self.assertEqual(data["average_duration"], 12)
        self.assertEqual(data["category_details"]["security"]["avg_duration"], 20)
        self.assertEqual(data["category_details"]["security"]["duration_observations"], 1)
        self.assertEqual(data["category_details"]["security"]["duration_penalty"], 20)
        self.assertEqual(data["trending_direction"], "not_assessed")
        report = health.render(data, health.performance(data), "trending", "fixture/repo")
        self.assertIn("20.0 min", report)
        self.assertIn("Not assessed", report)
        self.assertNotIn("34.48", report)
        self.assertNotIn("Improving", report)

    def test_invalid_pages_fail_not_zero(self):
        for pages in [[], {}, [{"total_count": False, "workflow_runs": []}],
                      [{"total_count": 1, "workflow_runs": [{}]}],
                      [{"total_count": 1, "workflow_runs": [dict(run_fixture(1), created_at="garbage")]}]]:
            with self.assertRaises(ValueError):
                health.analyze(pages, START, END)

    def test_workflow_does_not_enable_schedule_and_issue_write_is_gated(self):
        self.assertIn("# schedule:", WORKFLOW)
        self.assertNotIn("\n  schedule:", WORKFLOW)
        collect, tail = WORKFLOW.split("  generate-alerts:\n")
        alerts, summary = tail.split("  summary:\n")
        self.assertIn("contents: read\n      actions: read", collect)
        self.assertNotIn("issues: write", collect)
        self.assertIn("persist-credentials: false", collect)
        self.assertIn("coverage_complete == 'true'", alerts)
        self.assertIn("alert_needed == 'true'", alerts)
        self.assertIn("github.event.inputs.enable_alerts == 'true'", alerts)
        self.assertIn("github.event_name == 'workflow_dispatch'", alerts)
        self.assertIn("default: true", collect)
        self.assertIn("github.ref == format('refs/heads/{0}', github.event.repository.default_branch)", alerts)
        self.assertNotIn("Alert notification sent", alerts)
        self.assertIn("COLLECTION_RESULT", summary)

    def test_workflow_collection_validates_input_and_outputs_artifact_without_live_api(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            fake_gh = bin_dir / "gh"
            log = root / "calls"
            fake_gh.write_text('#!/bin/bash\nset -eu\nprintf "%s\\n" "$*" >> "$CALL_LOG"\nprintf \'%s\\n\' \'[{"total_count":0,"workflow_runs":[]}]\'\n')
            fake_gh.chmod(0o700)
            output = root / "output"
            env = dict(PATH=str(bin_dir) + os.pathsep + os.environ["PATH"], CALL_LOG=str(log),
                       GITHUB_WORKSPACE=str(ROOT), RUNNER_TEMP=str(root), GITHUB_REPOSITORY="fixture/repo",
                       GITHUB_OUTPUT=str(output), MONITORING_SCOPE="detailed")
            code = step("Collect and assess the bounded workflow inventory")
            for invalid in ["0", "366", "-1", "2 days", "1+1", "007"]:
                self.assertEqual(shell(code, root, **env, TIME_RANGE=invalid).returncode, 2)
            self.assertFalse(log.exists())
            result = shell(code, root, **env, TIME_RANGE="7")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("api --paginate --slurp -X GET repos/fixture/repo/actions/runs", log.read_text())
            values = dict(line.split("=", 1) for line in output.read_text().splitlines())
            self.assertEqual(values["health_score"], "unavailable")
            self.assertEqual(values["alert_needed"], "false")
            artifact = root / "monitoring/analysis"
            self.assertTrue((artifact / "reports/monitoring-dashboard.md").exists())
            self.assertTrue((artifact / "metrics/performance_analysis.json").exists())
            data = json.loads((artifact / "metrics/health_analysis.json").read_text())
            self.assertIsNone(data["overall_health"])

    def test_alert_step_rejects_unmeasured_scores_and_only_calls_mock_for_valid_critical(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake_gh = root / "gh"
            log = root / "alert-log"
            fake_gh.write_text('#!/bin/bash\nprintf "%s\\n" "$*" >> "$ALERT_LOG"\n')
            fake_gh.chmod(0o700)
            code = step("Create Health Alert Issue").replace("${{ github.repository }}", "fixture/repo").replace("${{ github.run_id }}", "123")
            env = dict(PATH=str(root) + os.pathsep + os.environ["PATH"], ALERT_LOG=str(log),
                       EVENT_NAME="workflow_dispatch", ENABLE_ALERTS="true",
                       DEFAULT_BRANCH="main", REQUESTED_REF="refs/heads/main")
            for score, status, complete in [("0.00", "critical", "false"), ("unavailable", "unavailable", "true"),
                                             ("50.00", "critical", "true"), ("0.00", "excellent", "true")]:
                result = shell(code, root, **env, HEALTH_SCORE=score, HEALTH_STATUS=status, COVERAGE_COMPLETE=complete)
                self.assertEqual(result.returncode, 2)
            for override in [
                {"ENABLE_ALERTS": ""},
                {"ENABLE_ALERTS": "false"},
                {"ENABLE_ALERTS": "TRUE"},
                {"ENABLE_ALERTS": "unexpected"},
                {"EVENT_NAME": "schedule"},
                {"REQUESTED_REF": "refs/heads/other"},
                {"DEFAULT_BRANCH": ""},
            ]:
                result = shell(code, root, **(env | override), HEALTH_SCORE="0.00",
                               HEALTH_STATUS="critical", COVERAGE_COMPLETE="true")
                self.assertEqual(result.returncode, 2, result.stderr)
            self.assertFalse(log.exists())
            result = shell(code, root, **env, HEALTH_SCORE="49.99", HEALTH_STATUS="critical", COVERAGE_COMPLETE="true")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("issue create", log.read_text())
            self.assertIn("no external notification was sent", result.stdout)


if __name__ == "__main__":
    unittest.main()
