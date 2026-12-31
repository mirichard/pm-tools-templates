"""Exercise the real health-check entrypoint, including failure propagation."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/check-workflow-health.sh"
VALID = """name: Fixture
on: push
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
"""


class WorkflowHealthTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.workflows = self.root / ".github/workflows"
        self.workflows.mkdir(parents=True)
        self.env = os.environ.copy()

    def run_check(self, mode):
        return subprocess.run(
            ["bash", str(SCRIPT), mode], cwd=self.root, env=self.env,
            text=True, capture_output=True, check=False,
        )

    def test_valid_workflows_and_archived_files(self):
        (self.workflows / "valid.yml").write_text(VALID)
        (self.workflows / "also-valid.yaml").write_text(VALID)
        archive = self.workflows / "archive"
        archive.mkdir()
        (archive / "disabled.yml").write_text("invalid: [")
        result = self.run_check("lint")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("2 top-level workflow files", result.stdout)

    def test_invalid_expression_fails_and_preserves_report(self):
        (self.workflows / "invalid.yaml").write_text(
            VALID.replace("echo ok", "echo ${{ github.run_started_at }}")
        )
        result = self.run_check("lint")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("Actions syntax passed", result.stdout)
        report = (self.root / "health-reports/actionlint.txt").read_text()
        self.assertIn("run_started_at", report)

    def test_malformed_yaml_fails(self):
        (self.workflows / "invalid.yml").write_text("jobs: [")
        self.assertNotEqual(self.run_check("lint").returncode, 0)

    def test_no_workflows_fails(self):
        self.assertNotEqual(self.run_check("lint").returncode, 0)

    RISK_WORKFLOW = """name: Risk fixture
on: workflow_call
jobs:
  escalation:
    runs-on: ubuntu-latest
    concurrency:
      group: pmtt-risk-critical-escalation-v1
      queue: max
    steps:
      - run: echo risk
"""
    RISK_FILE = "risk-management-assessment.yml"

    def write_risk_fixture(self, content=None):
        risk = self.workflows / self.RISK_FILE
        risk.write_text(self.RISK_WORKFLOW if content is None else content)
        return risk

    def test_risk_queue_is_validated_then_linted(self):
        risk = self.write_risk_fixture()
        result = self.run_check("lint")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Validated exact risk escalation concurrency queue policy", result.stdout)
        self.assertEqual(risk.read_text(), self.RISK_WORKFLOW)
        self.assertFalse(list(self.workflows.glob(".risk-actionlint.*")))

    def test_risk_wrong_queue_or_cancel_or_group_fails_closed(self):
        for content in (
            self.RISK_WORKFLOW.replace("queue: max", "queue: single"),
            self.RISK_WORKFLOW.replace("queue: max", "queue: max\n      cancel-in-progress: true"),
            self.RISK_WORKFLOW.replace("queue: max", "queue: max\n      cancel-in-progress: false"),
            self.RISK_WORKFLOW.replace("queue: max", "# no queue"),
            self.RISK_WORKFLOW.replace("group: pmtt-risk-critical-escalation-v1", "group: wrong-group"),
            self.RISK_WORKFLOW.replace("queue: max", "queue: max\n      queue: max"),
        ):
            with self.subTest(content=content):
                risk = self.write_risk_fixture(content)
                result = self.run_check("lint")
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn("Actions syntax passed", result.stdout)
                self.assertIn("compatibility validation failed", result.stdout + result.stderr)
                self.assertEqual(risk.read_text(), content)
                self.assertFalse(list(self.workflows.glob(".risk-actionlint.*")))

    def test_unrelated_queue_is_not_normalized(self):
        self.write_risk_fixture()
        (self.workflows / "unrelated.yml").write_text(
            VALID.replace("jobs:", "concurrency:\n  group: unrelated\n  queue: max\njobs:"))
        result = self.run_check("lint")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("Actions syntax passed", result.stdout)
        self.assertIn("queue", (self.root / "health-reports/actionlint.txt").read_text())

    def test_other_unknown_property_in_target_is_not_normalized(self):
        self.write_risk_fixture(self.RISK_WORKFLOW.replace(
            "    steps:", "    unrecognized-test-property: true\n    steps:"))
        result = self.run_check("lint")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unrecognized-test-property",
                      (self.root / "health-reports/actionlint.txt").read_text())

    def test_target_malformed_yaml_and_invalid_expression_are_not_normalized(self):
        for content in (
            self.RISK_WORKFLOW.replace("    steps:", "    steps: ["),
            self.RISK_WORKFLOW.replace("echo risk", "echo ${{ github.run_started_at }}"),
        ):
            with self.subTest(content=content):
                risk = self.write_risk_fixture(content)
                result = self.run_check("lint")
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn("Actions syntax passed", result.stdout)
                self.assertEqual(risk.read_text(), content)
                self.assertFalse(list(self.workflows.glob(".risk-actionlint.*")))

    def fake_actionlint(self, exit_code=0):
        bindir = self.root / "bin"
        bindir.mkdir()
        lint = bindir / "actionlint"
        lint.write_text(
            "#!/usr/bin/env python3\n"
            "import json, sys\nfrom pathlib import Path\n"
            "args = sys.argv[1:]\n"
            "files = {arg: Path(arg).read_bytes().hex() for arg in args if not arg.startswith('-')}\n"
            "Path('actionlint-invocation.json').write_text(json.dumps({'args': args, 'files': files}))\n"
            f"sys.exit({exit_code})\n")
        lint.chmod(0o755)
        self.env["PATH"] = str(bindir) + os.pathsep + self.env["PATH"]

    def test_compatibility_passes_all_files_and_only_changes_approved_line(self):
        risk = self.write_risk_fixture()
        ordinary = self.workflows / "ordinary.yml"
        ordinary.write_text(VALID)
        self.fake_actionlint()
        result = self.run_check("lint")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        invocation = json.loads((self.root / "actionlint-invocation.json").read_text())
        args, files = invocation["args"], invocation["files"]
        self.assertEqual(args[:2], ["-shellcheck=", "-pyflakes="])
        self.assertEqual(len(files), 2)
        self.assertIn(".github/workflows/ordinary.yml", files)
        self.assertEqual(bytes.fromhex(files[".github/workflows/ordinary.yml"]), ordinary.read_bytes())
        compat = next(name for name in files if name.endswith("/" + self.RISK_FILE))
        self.assertIn(".risk-actionlint.", compat)
        expected = self.RISK_WORKFLOW.replace(
            "      queue: max",
            "      # queue: max (independently validated above)").encode()
        self.assertEqual(bytes.fromhex(files[compat]), expected)
        self.assertEqual(risk.read_bytes(), self.RISK_WORKFLOW.encode())
        self.assertFalse(list(self.workflows.glob(".risk-actionlint.*")))

    def test_lint_failure_still_propagates_after_compatibility_validation(self):
        self.write_risk_fixture()
        self.fake_actionlint(exit_code=17)
        result = self.run_check("lint")
        self.assertEqual(result.returncode, 17)
        self.assertIn("Validated exact risk escalation concurrency queue policy", result.stdout)
        self.assertNotIn("Actions syntax passed", result.stdout)
        self.assertFalse(list(self.workflows.glob(".risk-actionlint.*")))

    # Realistic fixture bodies, captured from actually running `npm audit
    # --json` against a real lockfile (clean) and against a deliberately
    # broken registry URL (operational error) - see PR #1287 commit history
    # for the live commands used to capture these shapes. The two are
    # deliberately different JSON shapes: a real report always has both
    # `vulnerabilities` and `auditReportVersion`; an operational error has
    # neither.
    CLEAN_REPORT = '{"auditReportVersion":2,"vulnerabilities":{},"metadata":{"vulnerabilities":{"total":0,"info":0,"low":0,"moderate":0,"high":0,"critical":0}}}'
    VULNERABLE_REPORT = (
        '{"auditReportVersion":2,"vulnerabilities":{"tar":{"severity":"high"}},'
        '"metadata":{"vulnerabilities":{"total":1,"info":0,"low":0,"moderate":0,"high":1,"critical":0}}}'
    )
    OPERATIONAL_ERROR = (
        '{"message":"403 Forbidden","method":"POST","statusCode":403,'
        '"body":"request blocked","error":{"summary":"","detail":""}}'
    )

    def fake_npm(self, exit_code, body=None):
        if body is None:
            body = self.CLEAN_REPORT if exit_code == 0 else self.VULNERABLE_REPORT
        for filename in ("package.json", "package-lock.json"):
            (self.root / filename).write_text("{}")
        bindir = self.root / "bin"
        bindir.mkdir()
        npm = bindir / "npm"
        escaped = body.replace("'", "'\\''")
        npm.write_text(
            '#!/bin/bash\nprintf "%s\\n" "$@" > npm-args.txt\n'
            f"echo '{escaped}'\n"
            f'exit {exit_code}\n'
        )
        npm.chmod(0o755)
        self.env["PATH"] = str(bindir) + os.pathsep + self.env["PATH"]

    def test_successful_audit_scope(self):
        self.fake_npm(0)
        result = self.run_check("audit")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "npm-args.txt").read_text().splitlines(), [
            "audit", "--package-lock-only", "--ignore-scripts", "--omit=dev",
            "--audit-level=moderate", "--json",
        ])

    def test_vulnerability_failure_propagates(self):
        self.fake_npm(1, body=self.VULNERABLE_REPORT)
        result = self.run_check("audit")
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("audit passed", result.stdout)
        self.assertIn("found vulnerabilities", result.stderr)
        self.assertNotIn("tool/registry/parse error", result.stderr)
        self.assertIn('"tar"', (self.root / "health-reports/npm-audit.json").read_text())

    def test_tool_or_network_failure_is_distinguished_from_a_finding(self):
        self.fake_npm(1, body=self.OPERATIONAL_ERROR)
        result = self.run_check("audit")
        self.assertEqual(result.returncode, 2)
        self.assertNotIn("audit passed", result.stdout)
        self.assertIn("tool/registry/parse error", result.stderr)
        self.assertNotIn("found vulnerabilities", result.stderr)

    def test_malformed_report_is_detected(self):
        self.fake_npm(1, body="not valid json at all")
        result = self.run_check("audit")
        self.assertEqual(result.returncode, 2)
        self.assertIn("tool/registry/parse error", result.stderr)
        self.assertIn("malformed", result.stderr)

    def test_zero_exit_with_operational_error_shape_still_fails(self):
        # Defensive case: if npm ever exits 0 without a valid report shape
        # (shouldn't happen, but the check must not treat that as "passed").
        self.fake_npm(0, body=self.OPERATIONAL_ERROR)
        result = self.run_check("audit")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("audit passed", result.stdout)


    def test_qa_malformed_error_report(self):
        self.fake_npm(0, '{"auditReportVersion":"invalid","vulnerabilities":null,"error":{"message":"registry unavailable"}}')
        self.assertEqual(self.run_check("audit").returncode, 2)

    def test_error_plus_valid_report(self):
        data = json.loads(self.CLEAN_REPORT)
        data["error"] = {"message": "registry unavailable"}
        self.fake_npm(0, json.dumps(data))
        self.assertEqual(self.run_check("audit").returncode, 2)

    def test_below_threshold_findings_pass(self):
        self.fake_npm(0, self.VULNERABLE_REPORT.replace('"high"', '"low"').replace('"low":0,', '"high":0,'))
        self.assertEqual(self.run_check("audit").returncode, 0)

    def test_actionable_findings_with_zero_exit_fail_operationally(self):
        self.fake_npm(0, self.VULNERABLE_REPORT)
        self.assertEqual(self.run_check("audit").returncode, 2)

    def test_clean_report_with_nonzero_exit_fails_operationally(self):
        self.fake_npm(1, self.CLEAN_REPORT)
        self.assertEqual(self.run_check("audit").returncode, 2)

    def test_invalid_schema_variants(self):
        for patch in ({"auditReportVersion": 3}, {"vulnerabilities": []}, {"metadata": None},
                      {"vulnerabilities": {"tar": {"severity": "unknown"}}}):
            with self.subTest(patch=patch):
                data = json.loads(self.CLEAN_REPORT)
                data.update(patch)
                if (self.root / "bin/npm").exists():
                    (self.root / "bin/npm").unlink()
                    (self.root / "bin").rmdir()
                self.fake_npm(0, json.dumps(data))
                self.assertEqual(self.run_check("audit").returncode, 2)

    def test_missing_manifests_fail(self):
        result = self.run_check("audit")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("are required", result.stderr)

    def test_unknown_mode_fails(self):
        self.assertEqual(self.run_check("unknown").returncode, 2)


if __name__ == "__main__":
    unittest.main()
