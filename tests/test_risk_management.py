"""Run risk workflow boundaries with isolated mock GitHub and Git processes."""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / '.github' / 'workflows'


def workflow(name):
    return yaml.safe_load((WORKFLOWS / (name + '.yml')).read_text())


def step(job, name):
    return next(s for s in job['steps'] if s.get('name') == name)


class RiskWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.main = workflow('risk-management')
        self.engine = workflow('risk-management-assessment')
        self.report = workflow('risk-management-report')
        self.register = workflow('risk-management-register')
        self.assessment = self.engine['jobs']['assessment']
        self.escalation = self.engine['jobs']['escalation']
        self.proposal = self.main['jobs']['risk-management']

    def test_fixed_events_and_permissions(self):
        trigger = self.main[True]
        self.assertEqual(trigger['issues']['types'], ['opened', 'edited', 'labeled'])
        self.assertEqual(trigger['schedule'], [{'cron': '0 10 * * 2,5'}])
        self.assertIsNone(trigger['workflow_dispatch'])
        self.assertEqual(trigger['workflow_call']['inputs']['update_register'],
                         {'type': 'boolean', 'default': False})
        self.assertIsNone(self.report[True]['workflow_dispatch'])
        self.assertIsNone(self.register[True]['workflow_dispatch'])
        self.assertEqual(set(self.engine[True]), {'workflow_call'})
        self.assertEqual(self.assessment['permissions'], {'issues': 'read'})
        self.assertEqual(self.escalation['permissions'], {'issues': 'write'})
        self.assertEqual(self.escalation['needs'], 'assessment')
        self.assertEqual(self.escalation['if'], "needs.assessment.outputs.risk_level == 'CRITICAL'")
        self.assertEqual(self.engine['env']['GH_REPO'], '${{ github.repository }}')
        self.assertNotIn('STATUS_REPORT_PR_TOKEN', json.dumps(self.engine))
        self.assertNotIn('actions/checkout', json.dumps(self.engine))
        for caller in (self.main, self.report):
            self.assertEqual(caller['jobs']['assessment']['uses'],
                             './.github/workflows/risk-management-assessment.yml')
            self.assertEqual(caller['jobs']['assessment']['permissions'], {'issues': 'write'})
        self.assertEqual(self.report['jobs']['report']['needs'], 'assessment')
        self.assertEqual(self.report['jobs']['report']['permissions'], {})
        self.assertNotIn('STATUS_REPORT_PR_TOKEN', json.dumps(self.report))
        self.assertNotIn('pull-requests', json.dumps(self.report))
        self.assertEqual(self.proposal['needs'], 'assessment')
        self.assertEqual(self.proposal['permissions'],
                         {'contents': 'write', 'issues': 'read', 'pull-requests': 'write'})
        self.assertEqual(self.proposal['if'], "github.event_name == 'schedule' || inputs.update_register")
        self.assertEqual(self.register['jobs']['register']['with'], {'update_register': True})
        self.assertEqual(self.register['jobs']['register']['uses'], './.github/workflows/risk-management.yml')
        self.assertIn('STATUS_REPORT_PR_TOKEN', self.register['jobs']['register']['secrets'])
        self.assertEqual(next(item for item in self.proposal["steps"] if item.get("id") == "render")["env"]["INCLUDE_METRICS"],
                         "${{ github.event_name == 'schedule' }}")
        self.assertEqual(step(self.report['jobs']['report'], 'Upload risk metrics')['with']['if-no-files-found'], 'error')
        self.assertEqual(step(self.report['jobs']['report'], 'Upload risk metrics')['with']['name'],
                         'risk-metrics-${{ github.run_id }}-${{ github.run_attempt }}')
        for name in ('risk-management.yml', 'risk-management-assessment.yml', 'risk-management-report.yml',
                     'risk-management-register.yml'):
            for event in ('push', 'pull_request'):
                self.assertIn('.github/workflows/' + name, workflow('lint-templates')[True][event]['paths'])
                self.assertIn('tests/test_risk_management.py', workflow('lint-templates')[True][event]['paths'])

    def test_proposal_condition_matrix(self):
        # Evaluate the actual workflow expression with the shared JS/GitHub subset.
        expression = self.proposal['if']
        cases = [('issues', False, False), ('workflow_dispatch', False, False),
                 ('schedule', False, True), ('workflow_dispatch', True, True)]
        for event, update, expected in cases:
            output = subprocess.check_output(['node', '-e',
                'const [e,u,x]=JSON.parse(process.argv[1]);'
                'console.log(Boolean(require("node:vm").runInNewContext(x,{github:{event_name:e},inputs:{update_register:u}})));',
                json.dumps([event, update, expression])], text=True)
            self.assertEqual(output.strip(), str(expected).lower())

def _producer_workflow():
    return workflow("risk-management-assessment")


def _producer_inline(step):
    script = step["run"]
    return script.split("python3 - <<'PYTHON'\n", 1)[1].rsplit("\nPYTHON\n", 1)[0]


def _producer_issue(number, labels, *, title=None, state="open", body=None, user=None):
    return {
        "number": number, "state": state, "title": title or f"Issue {number}",
        "created_at": "2026-12-30T10:00:00Z",
        "labels": [{"name": name} for name in labels], "body": body, "user": user,
    }


_PRODUCER_TAXONOMY = {
    "critical", "high-risk", "medium-risk", "low-risk", "risk", "🟡 At Risk",
    "alert", "blocker", "escalation", "type:operational", "high-priority",
}
_PRODUCER_BOT = {"login": "github-actions[bot]", "id": 41898282}
_PRODUCER_HUMAN = {"login": "human-reviewer", "id": 12345}
_PRODUCER_LABEL_QUERY = "repos/{owner}/{repo}/labels?per_page=100"
_PRODUCER_ISSUE_QUERY = "repos/{owner}/{repo}/issues?state=open&per_page=100&sort=created&direction=asc"
_PRODUCER_LEGACY_ALERT = {
    "title": "🚨 CRITICAL ALERT: Risk Score 195 - Immediate Action Required",
    "body": "# 🚨 CRITICAL PROJECT ALERT\n\n**This is an automated alert. Please respond within 2 hours.**",
    "labels": ["alert", "critical", "high-priority"],
}
_PRODUCER_LEGACY_ESCALATION = {
    "title": "🚨 CRITICAL: Risk Escalation Required - Score: 25",
    "body": "## 🚨 Critical Risk Escalation\n\n*Auto-generated by Risk Management Workflow*",
    "labels": ["escalation", "critical", "risk", "high-priority", "type:operational"],
}


class RiskAssessmentProducerTests(unittest.TestCase):
    """Exercise inline workflow code; never contact production APIs."""

    @classmethod
    def setUpClass(cls):
        cls.workflow = _producer_workflow()
        steps = cls.workflow["jobs"]["assessment"]["steps"]
        cls.analysis = next(step for step in steps if step.get("id") == "risk-analysis")
        cls.summary = next(step for step in steps if step.get("name") == "Risk summary")
        cls.context = {"__name__": "producer_regression_test"}
        exec(compile(_producer_inline(cls.analysis), "risk-analysis", "exec"), cls.context)

    def _direct(self, rows):
        return self.context["score_inventory"](rows)

    def _scenario(self, labels):
        return self._direct([_producer_issue(i, names) for i, names in enumerate(labels, 1)])

    def _assert_score(self, result, score, band, count, counts, blockers, unclassified, conflicts, status):
        self.assertEqual(result["total_risk_score"], score)
        self.assertEqual(result["risk_level"], band)
        self.assertEqual(result["qualifying_count"], count)
        self.assertEqual(tuple(result["risk_breakdown"][k] for k in
                               ("critical_risks", "high_risks", "medium_risks", "low_risks")), counts)
        self.assertEqual(result["risk_breakdown"]["blockers"], blockers)
        components = tuple(result["score_breakdown"][k] for k in
                           ("critical_score", "high_score", "medium_score", "low_score", "blocker_score"))
        self.assertEqual(components, tuple(n * w for n, w in zip((*counts, blockers), (25, 15, 10, 5, 10))))
        self.assertEqual(sum(components), score)
        self.assertEqual(sum(row["score"] for row in result["findings"]), score)
        self.assertEqual(result["unclassified_count"], unclassified)
        self.assertEqual(result["severity_conflict_count"], conflicts)
        self.assertEqual(result["assessment_status"], status)

    def test_S01_S20_scoring_fixtures(self):
        N, F, T = "NO_QUALIFYING_FINDINGS", "FINDINGS_PRESENT", "NEEDS_TRIAGE"
        cases = [
            ("S01", [], 0, "LOW", 0, (0,0,0,0), 0,0,0,N),
            ("S02", [["low-risk"]], 5, "LOW", 1, (0,0,0,1), 0,0,0,F),
            ("S03", [["medium-risk"]], 10, "MEDIUM", 1, (0,0,1,0), 0,0,0,F),
            ("S04", [["low-risk"],["low-risk"]], 10, "MEDIUM", 2, (0,0,0,2), 0,0,0,F),
            ("S05", [["high-risk"]], 15, "HIGH", 1, (0,1,0,0), 0,0,0,F),
            ("S06", [["blocker"]], 10, "MEDIUM", 1, (0,0,0,0), 1,0,0,F),
            ("S07", [["medium-risk","blocker"]], 20, "CRITICAL", 1, (0,0,1,0), 1,0,0,F),
            ("S08", [["critical"]], 25, "CRITICAL", 1, (1,0,0,0), 0,0,0,F),
            ("S09", [["high-risk"],["low-risk"]], 20, "CRITICAL", 2, (0,1,0,1), 0,0,0,F),
            ("S10", [["critical","high-risk","medium-risk","low-risk","blocker"]], 35, "CRITICAL", 1, (1,0,0,0), 1,0,1,T),
            ("S11", [["critical"],["low-risk"]], 30, "CRITICAL", 2, (1,0,0,1), 0,0,0,F),
            ("S12", [["critical"],["medium-risk"]], 35, "CRITICAL", 2, (1,0,1,0), 0,0,0,F),
            ("S13", [["risk"]], 0, "LOW", 1, (0,0,0,0), 0,1,0,T),
            ("S14", [["risk","blocker"]], 10, "MEDIUM", 1, (0,0,0,0), 1,1,0,T),
            ("S15", [["🟡 At Risk"]], 0, "LOW", 1, (0,0,0,0), 0,1,0,T),
            ("S16", [["bug","type:bug","priority-high"]], 0, "LOW", 0, (0,0,0,0), 0,0,0,N),
            ("S17", [["bug","type:bug","medium-risk"]], 10, "MEDIUM", 1, (0,0,1,0), 0,0,0,F),
            ("S18", [["risk"],["critical"]], 25, "CRITICAL", 2, (1,0,0,0), 0,1,0,T),
            ("S19", [["high-risk","high-risk"]], 15, "HIGH", 1, (0,1,0,0), 0,0,0,F),
            ("S20", [["blocker"],["blocker"]], 20, "CRITICAL", 2, (0,0,0,0), 2,0,0,F),
        ]
        for case, labels, *expected in cases:
            with self.subTest(case=case):
                result = self._scenario(labels)
                self._assert_score(result, *expected)
                self.assertEqual(result["scope"]["open_issues_scanned"], len(labels))

    def test_direct_classifier_thresholds_and_invalid_scores(self):
        classify = self.context["classify"]
        for score, expected in [(0,"LOW"),(1,"LOW"),(9,"LOW"),(10,"MEDIUM"),(14,"MEDIUM"),
                                (15,"HIGH"),(19,"HIGH"),(20,"CRITICAL"),(30,"CRITICAL"),(31,"CRITICAL")]:
            with self.subTest(score=score):
                self.assertEqual(classify(score), expected)
        for score in (-1, 2.5, "0", False, None):
            with self.subTest(invalid_score=score), self.assertRaises(self.context["AssessmentError"]):
                classify(score)

    def test_UTC01_UTC11_and_invalid_inputs(self):
        schedule = self.context["next_scheduled"]
        utc_string = self.context["utc_string"]
        date = self.context["datetime"]
        cases = [
            ("UTC01", "2026-12-29T09:59:59Z","2026-12-29T10:00:00Z"),
            ("UTC02", "2026-12-29T10:00:00Z","2027-01-01T10:00:00Z"),
            ("UTC03", "2026-12-29T10:00:55Z","2027-01-01T10:00:00Z"),
            ("UTC04", "2026-12-31T23:59:59Z","2027-01-01T10:00:00Z"),
            ("UTC05", "2027-01-01T09:59:59Z","2027-01-01T10:00:00Z"),
            ("UTC06", "2027-01-01T10:00:00Z","2027-01-05T10:00:00Z"),
            ("UTC07", "2027-01-01T10:00:01Z","2027-01-05T10:00:00Z"),
            ("UTC08", "2027-01-02T00:00:00Z","2027-01-05T10:00:00Z"),
            ("UTC09", "2027-03-14T10:00:00Z","2027-03-16T10:00:00Z"),
            ("UTC10", "2028-02-29T10:00:00Z","2028-03-03T10:00:00Z"),
            ("UTC11", "2026-12-29T05:00:00-05:00","2027-01-01T10:00:00Z"),
        ]
        for case, source, expected in cases:
            with self.subTest(case=case):
                self.assertEqual(utc_string(schedule(date.fromisoformat(source.replace("Z","+00:00")))), expected)
        for source in ("not-a-date", date(2026,12,29)):
            with self.subTest(invalid_time=source), self.assertRaises(self.context["AssessmentError"]):
                schedule(source)

    def _shell_fixture(self, issue_pages, *, labels=None, failure="", raw_issues=None, expect_success=True):
        """Actual workflow run, with a strict argv-checking paginated CLI fixture."""
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            mock = folder / "gh"
            mock.write_text("""#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
with open(os.environ["MOCK_LOG"], "a", encoding="utf-8") as stream:
    stream.write(json.dumps(sys.argv[1:]) + "\\n")
assert sys.argv[1:4] == ["api", "--paginate", "--slurp"]
assert len(sys.argv) == 5
label_query = "repos/{owner}/{repo}/labels?per_page=100"
issue_query = "repos/{owner}/{repo}/issues?state=open&per_page=100&sort=created&direction=asc"
mode = os.environ["MOCK_FAILURE"]
if sys.argv[4] == label_query:
    if mode == "label_auth":
        sys.exit(1)
    print(Path(os.environ["MOCK_LABELS"]).read_text())
elif sys.argv[4] == issue_query:
    if mode == "issue_rate_limit":
        sys.exit(1)
    if mode == "later_page_failure":
        print("[[]]")
        sys.exit(1)
    print(Path(os.environ["MOCK_ISSUES"]).read_text())
else:
    raise AssertionError("unexpected mutation or query")
""", encoding="utf-8")
            mock.chmod(0o700)
            names = sorted(_PRODUCER_TAXONOMY if labels is None else labels)
            label_fixture, issue_fixture = folder/"label.json", folder/"issues.json"
            label_fixture.write_text(json.dumps([[{"name":name} for name in names[:5]],
                                                 [{"name":name} for name in names[5:]]]), encoding="utf-8")
            issue_fixture.write_text(raw_issues if raw_issues is not None else json.dumps(issue_pages), encoding="utf-8")
            snapshot_dir, outputs, summary, log = [folder/n for n in ("snapshot","out","summary","log")]
            env = {**os.environ, "PATH": f"{folder}:"+os.environ["PATH"], "GH_TOKEN":"synthetic-token",
                   "GITHUB_REPOSITORY":"fixture-owner/fixture-repo", "GITHUB_RUN_ID":"12345",
                   "GITHUB_RUN_ATTEMPT":"2", "RISK_SNAPSHOT_DIR":str(snapshot_dir),
                   "GITHUB_OUTPUT":str(outputs), "GITHUB_STEP_SUMMARY":str(summary),
                   "MOCK_LABELS":str(label_fixture), "MOCK_ISSUES":str(issue_fixture),
                   "MOCK_FAILURE":failure, "MOCK_LOG":str(log),
                   "CRITICAL_RISK_THRESHOLD":"20", "HIGH_RISK_THRESHOLD":"15", "MEDIUM_RISK_THRESHOLD":"10"}
            result = subprocess.run(["bash","-eo","pipefail","-c",self.analysis["run"]], cwd=folder,
                                    env=env, capture_output=True, text=True, timeout=20)
            commands = [json.loads(line) for line in log.read_text().splitlines()]
            self.assertEqual(commands[0], ["api","--paginate","--slurp",_PRODUCER_LABEL_QUERY])
            if not expect_success:
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertIn("Risk assessment failed:", result.stderr)
                self.assertNotIn("synthetic-token", result.stderr)
                self.assertFalse(outputs.exists())
                self.assertFalse(snapshot_dir.exists())
                return result.stderr, commands
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(commands, [["api","--paginate","--slurp",_PRODUCER_LABEL_QUERY],
                                        ["api","--paginate","--slurp",_PRODUCER_ISSUE_QUERY]])
            self.assertEqual(sorted(p.name for p in snapshot_dir.iterdir()),
                             ["risk-metrics.json","risk-snapshot.json"])
            spath, mpath = snapshot_dir/"risk-snapshot.json", snapshot_dir/"risk-metrics.json"
            snapshot, metrics = json.loads(spath.read_text()), json.loads(mpath.read_text())
            values = dict(line.split("=",1) for line in outputs.read_text().splitlines())
            projected = {k:v for k,v in snapshot.items() if k!="findings"}
            projected["qualifying_issue_numbers"] = [item["number"] for item in snapshot["findings"]]
            self.assertEqual(metrics, projected)
            self.assertEqual(snapshot["schema_version"], 2)
            self.assertEqual(snapshot["repository"], env["GITHUB_REPOSITORY"])
            self.assertEqual((snapshot["run_id"],snapshot["run_attempt"]), ("12345","2"))
            self.assertEqual(values["artifact_name"], "risk-snapshot-12345-2")
            self.assertEqual(values["snapshot_sha256"], hashlib.sha256(spath.read_bytes()).hexdigest())
            self.assertEqual(values["metrics_sha256"], hashlib.sha256(mpath.read_bytes()).hexdigest())
            for key in ("risk_level","assessment_status","total_risk_score","qualifying_count",
                        "unclassified_count","severity_conflict_count","assessment_date","next_assessment_at"):
                self.assertEqual(values[key], str(snapshot[key]))
            for breakdown in ("risk_breakdown", "score_breakdown"):
                for key, value in snapshot[breakdown].items():
                    self.assertEqual(values[key], str(value))
            self.assertNotIn("synthetic-token", spath.read_text()+mpath.read_text())
            self.assertNotIn("body", snapshot.get("findings", [{}])[0] if snapshot["findings"] else {})
            self.assertLessEqual(snapshot["scan_started_at"], snapshot["assessment_date"])
            self.assertEqual(snapshot["next_assessment_at"], self.context["utc_string"](
                self.context["next_scheduled"](self.context["datetime"].fromisoformat(snapshot["assessment_date"].replace("Z","+00:00")))))
            result = subprocess.run(["bash","-eo","pipefail","-c",self.summary["run"]], cwd=folder,
                                    env=env, capture_output=True, text=True, timeout=20)
            self.assertEqual(result.returncode, 0, result.stderr)
            text = summary.read_text()
            self.assertIn(f"Known label-derived subtotal: {snapshot['total_risk_score']} — {snapshot['risk_level']} score band", text)
            self.assertIn(snapshot["assessment_date"], text)
            self.assertIn(snapshot["next_assessment_at"], text)
            self.assertNotIn("Risk level acceptable", text)
            self.assertFalse((folder/"injected").exists())
            return snapshot, text

    def test_Q01_positive_union_all_severities(self):
        rows = [_producer_issue(i, [label]) for i,label in enumerate(
            ("critical","high-risk","medium-risk","low-risk","priority-medium"),1)]
        result, _ = self._shell_fixture([rows])
        self._assert_score(result,55,"CRITICAL",4,(1,1,1,1),0,0,0,"FINDINGS_PRESENT")
        self.assertEqual([row["number"] for row in result["findings"]], [1,2,3,4])

    def test_Q02_full_pagination_includes_31_and_101(self):
        rows = [_producer_issue(i, ["low-risk" if i==31 else "high-risk" if i==101 else "priority-high"])
                for i in range(1,102)]
        result, _ = self._shell_fixture([rows[:100],rows[100:]])
        self._assert_score(result,20,"CRITICAL",2,(0,1,0,1),0,0,0,"FINDINGS_PRESENT")
        self.assertEqual([row["number"] for row in result["findings"]], [31,101])
        self.assertEqual(result["scope"]["open_issues_scanned"],101)

    def test_Q03_exclusion_dedupe_and_scope(self):
        actual = _producer_issue(8,["high-risk"])
        rows = [
            _producer_issue(1,["critical"],state="closed"),
            {"number":2,"state":"open","pull_request":{}},
            _producer_issue(3,["critical","escalation"],body="<!-- pmtt-risk-escalation:v1 -->",user=_PRODUCER_BOT),
            _producer_issue(4,user=_PRODUCER_BOT,**_PRODUCER_LEGACY_ALERT),
            actual, actual,
        ]
        result, summary = self._shell_fixture([rows[:4],rows[4:]])
        self._assert_score(result,15,"HIGH",1,(0,1,0,0),0,0,0,"FINDINGS_PRESENT")
        self.assertEqual([row["number"] for row in result["findings"]],[8])
        self.assertEqual(result["scope"], {"open_issues_scanned":3,"excluded_prs":1,"excluded_closed":1,
                                         "duplicate_observations":1,"excluded_generated":2,"ambiguous_generated_count":0})
        self.assertIn("Action required within 24 hours; mitigation planning within 48 hours.", summary)

    def test_Q04_malformed_conflicting_and_api_failure_are_closed(self):
        variants = [
            ("contradiction", [[_producer_issue(1,["critical"])],[_producer_issue(1,["low-risk"])]], "", None),
            ("label_auth", [[]], "label_auth", None),
            ("rate_limit", [[]], "issue_rate_limit", None),
            ("failed_later_page", [], "later_page_failure", None),
            ("invalid_json", None, "", "{broken"),
            ("zero_pages", [], "", None),
            ("bad_page", [{}], "", None),
            ("unexpected_empty_intermediate", [[],[_producer_issue(1,["critical"])]], "", None),
            ("bad_record", [[{"number":0,"state":"open"}]], "", None),
            ("bad_labels", [[{**_producer_issue(1,[]),"labels":{}}]], "", None),
            ("missing_author", [[{k:v for k,v in _producer_issue(1,["critical"]).items() if k!="user"}]], "", None),
        ]
        for case, pages, failure, raw in variants:
            with self.subTest(case=case):
                self._shell_fixture(pages,failure=failure,raw_issues=raw,expect_success=False)
        successful, summary = self._shell_fixture([[]])
        self._assert_score(successful,0,"LOW",0,(0,0,0,0),0,0,0,"NO_QUALIFYING_FINDINGS")
        self.assertIn("No qualifying open risk findings", summary)
        self.assertIn("does not establish absence of project risk", summary)

    def test_Q05_exact_taxonomy_preflight(self):
        for missing in [set(["risk"]), {"risk","high-risk","medium-risk","low-risk","escalation"}]:
            with self.subTest(missing=sorted(missing)):
                labels=(_PRODUCER_TAXONOMY-missing)|{"RISK","priority-high","priority-medium"}
                message, commands = self._shell_fixture([[]],labels=labels,expect_success=False)
                self.assertIn("missing required risk labels",message)
                for name in missing:
                    self.assertIn(name,message)
                self.assertEqual(len(commands),1)
        self._shell_fixture([[]])

    def test_Q06_bot_marker_legacy_and_human_spoof(self):
        marker = "<!-- pmtt-risk-escalation:v1 -->"
        rows = [
            _producer_issue(1,["critical","escalation"],body=marker,user=_PRODUCER_BOT),
            _producer_issue(2,user=_PRODUCER_BOT,**_PRODUCER_LEGACY_ALERT),
            _producer_issue(3,user=_PRODUCER_BOT,**_PRODUCER_LEGACY_ESCALATION),
            _producer_issue(4,["escalation","critical"],body=marker,user=_PRODUCER_HUMAN),
            _producer_issue(5,user=_PRODUCER_HUMAN,**_PRODUCER_LEGACY_ALERT),
            _producer_issue(6,["escalation","critical"],body="no verified generated signature",user=_PRODUCER_BOT),
            _producer_issue(7,["escalation","critical"],body=marker,user={"login":"github-actions[bot]","id":99}),
        ]
        data, _ = self._shell_fixture([rows])
        self.assertEqual([row["number"] for row in data["findings"]],[4,5,6,7])
        self._assert_score(data,100,"CRITICAL",4,(4,0,0,0),0,0,0,"FINDINGS_PRESENT")
        self.assertEqual(data["scope"]["excluded_generated"],3)
        self.assertEqual(data["scope"]["ambiguous_generated_count"],4)

    def test_Q07_hostile_display_title_and_zero_unclassified(self):
        data, summary = self._shell_fixture([[_producer_issue(
            1,["risk"],title='$(touch injected) "\n| @mention <b>`x` ${{ secrets.GITHUB_TOKEN }}',
            body="private text not needed in snapshot")]])
        title = data["findings"][0]["title"]
        self.assertNotIn("\n",title)
        for unsafe in ("$(", "@", "|", "<", "`", "${{"):
            self.assertNotIn(unsafe,title)
        self._assert_score(data,0,"LOW",1,(0,0,0,0),0,1,0,"NEEDS_TRIAGE")
        self.assertIn("Severity triage required",summary)
        self.assertNotIn("No qualifying open risk findings",summary)

# Q08–Q11/Q15: real extracted escalation boundary with persistent GitHub mock.


class RiskEscalationTests(unittest.TestCase):
    def setUp(self):
        self.job = workflow("risk-management-assessment")["jobs"]["escalation"]
        self.command = next(s["run"] for s in self.job["steps"] if s["name"] == "Reconcile critical risk escalation")
        self.fixture_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.fixture_dir.cleanup)
        self.root = Path(self.fixture_dir.name)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.snapshot_dir = self.root / "snapshot"
        self.snapshot_dir.mkdir()
        self.state_path = self.root / "github-state.json"
        self.calls_path = self.root / "github-calls.jsonl"
        self.env = {**os.environ, "PATH": str(self.bin) + os.pathsep + os.environ["PATH"],
                    "GH_REPO": "example.invalid/repository", "GH_TOKEN": "mock-token",
                    "GITHUB_REPOSITORY": "example.invalid/repository", "GITHUB_RUN_ID": "100",
                    # Deliberately different from producer attempt: downstream-only rerun.
                    "GITHUB_RUN_ATTEMPT": "99", "RISK_SNAPSHOT_DIR": str(self.snapshot_dir),
                    "MOCK_STATE": str(self.state_path), "MOCK_CALLS": str(self.calls_path)}
        self._save_state({"issues": [], "comments": {}, "writes": []})
        gh = self.bin / "gh"
        gh.write_text(f"#!{sys.executable}\n" + r'''import json, os, sys
from pathlib import Path
args = sys.argv[1:]
state_path = Path(os.environ["MOCK_STATE"])
state = json.loads(state_path.read_text())
failure = os.environ.get("MOCK_ESCALATION_FAILURE", "")
assert os.environ["GH_REPO"] == "example.invalid/repository"
assert os.environ["GH_TOKEN"] == "mock-token"
with Path(os.environ["MOCK_CALLS"]).open("a") as log:
    log.write(json.dumps(args) + "\n")
base = "repos/{owner}/{repo}/issues"
bot = {"login": "github-actions[bot]", "id": 41898282}
if args[:3] == ["api", "--paginate", "--slurp"]:
    assert len(args) == 4
    endpoint = args[3]
    for label in ("alert", "escalation"):
        if endpoint == base + "?state=open&labels=" + label + "&per_page=100&sort=created&direction=asc":
            records = [issue for issue in state["issues"]
                       if issue["state"] == "open" and any(x["name"] == label for x in issue["labels"])]
            pages = [records[:1], records[1:]] if len(records) > 1 else [records]
            if failure == "lookup-" + label:
                # A nonzero later-page exit with plausible partial JSON must not be mistaken for success.
                print(json.dumps(pages[:1]))
                sys.exit(7)
            if failure == "invalid-page":
                print(json.dumps([{"oops": records}]))
                sys.exit(0)
            if failure == "empty-intermediate-page":
                print(json.dumps([[], records]))
                sys.exit(0)
            print(json.dumps(pages))
            sys.exit(0)
    if endpoint.startswith(base + "/") and endpoint.endswith("/comments?per_page=100"):
        number = endpoint[len(base) + 1:].split("/", 1)[0]
        assert number.isdecimal() and endpoint == base + "/" + number + "/comments?per_page=100"
        records = state["comments"].get(number, [])
        pages = [records[:1], records[1:]] if len(records) > 1 else [records]
        if failure == "comments":
            print(json.dumps(pages[:1]))
            sys.exit(8)
        print(json.dumps(pages))
        sys.exit(0)
    raise AssertionError(args)
assert args[:3] == ["api", "--method", "POST"] and args[-2:] == ["--input", "-"] and len(args) == 6
endpoint = args[3]
payload = json.load(sys.stdin)
if endpoint == base:
    assert set(payload) == {"title", "body", "labels"}
    assert payload["labels"] == ["type:operational", "critical", "risk", "escalation", "high-priority"]
    if failure == "create":
        sys.exit(9)
    number = 900 + len(state["issues"])
    row = {"number": number, "title": payload["title"], "body": payload["body"], "state": "open",
           "created_at": "2026-12-29T10:00:00Z", "user": bot,
           "labels": [{"name": x} for x in payload["labels"]]}
    state["issues"].append(row)
    state["writes"].append(["create", number, payload])
    result = {"number": number}
else:
    assert endpoint.startswith(base + "/") and endpoint.endswith("/comments")
    number = endpoint[len(base) + 1:].split("/", 1)[0]
    assert number.isdecimal() and endpoint == base + "/" + number + "/comments"
    assert set(payload) == {"body"}
    assert any(issue["number"] == int(number) and issue["state"] == "open" for issue in state["issues"])
    if failure == "comment":
        sys.exit(10)
    comment = {"id": 1000 + len(state["writes"]), "body": payload["body"], "user": bot}
    state["comments"].setdefault(number, []).append(comment)
    state["writes"].append(["comment", int(number), payload])
    result = {"id": comment["id"]}
state_path.write_text(json.dumps(state))
if failure in ("create-response-lost", "comment-response-lost"):
    sys.exit(11)
print(json.dumps(result))
''')
        gh.chmod(0o755)

    def _save_state(self, state):
        self.state_path.write_text(json.dumps(state))

    def _state(self):
        return json.loads(self.state_path.read_text())

    def _calls(self):
        return [json.loads(line) for line in self.calls_path.read_text().splitlines()] if self.calls_path.exists() else []

    def _make_snapshot(self, specs=((71, "critical", False),), *, run_id="100", attempt="1", minute=1,
                       override=None, metric_override=None):
        risk = {f"{key}_risks": 0 for key in ("critical", "high", "medium", "low")}
        risk["blockers"] = 0
        weights = {"critical": 25, "high": 15, "medium": 10, "low": 5}
        findings = []
        for number, severity, blocker in sorted(specs):
            key = severity.replace("-risk", "") if severity else None
            if key:
                risk[f"{key}_risks"] += 1
            risk["blockers"] += int(blocker)
            findings.append({"number": number, "title": '$(touch escalation-injected) "@human" <script>',
                             "created_at": "2026-01-01T00:00:00Z", "severity": severity, "blocker": blocker,
                             "unclassified": False, "severity_conflict": False,
                             "score": weights.get(key, 0) + (10 if blocker else 0)})
        points = {f"{key}_score": risk[f"{key}_risks"] * weight for key, weight in weights.items()}
        points["blocker_score"] = risk["blockers"] * 10
        total = sum(points.values())
        level = "CRITICAL" if total >= 20 else "HIGH" if total >= 15 else "MEDIUM" if total >= 10 else "LOW"
        snapshot = {"schema_version": 2, "repository": "example.invalid/repository",
                    "run_id": run_id, "run_attempt": attempt, "scan_started_at": "2026-12-29T10:00:00Z",
                    "assessment_date": f"2026-12-29T10:{minute:02}:00Z", "next_assessment_at": "2027-01-01T10:00:00Z",
                    "total_risk_score": total, "risk_level": level,
                    "assessment_status": "FINDINGS_PRESENT" if findings else "NO_QUALIFYING_FINDINGS",
                    "qualifying_count": len(findings), "unclassified_count": 0, "severity_conflict_count": 0,
                    "risk_breakdown": risk, "score_breakdown": points,
                    "thresholds": {"critical_threshold": 20, "high_threshold": 15, "medium_threshold": 10},
                    "scope": {"open_issues_scanned": len(findings), "excluded_prs": 0, "excluded_closed": 0,
                              "duplicate_observations": 0, "excluded_generated": 0, "ambiguous_generated_count": 0},
                    "findings": findings}
        if override:
            snapshot.update(override)
        metrics = {key: value for key, value in snapshot.items() if key != "findings"}
        metrics["qualifying_issue_numbers"] = [item["number"] for item in findings]
        if metric_override:
            metrics.update(metric_override)
        for name, value, variable in (("risk-snapshot.json", snapshot, "SNAPSHOT_SHA256"),
                                      ("risk-metrics.json", metrics, "METRICS_SHA256")):
            raw = json.dumps(value, ensure_ascii=False).encode()
            (self.snapshot_dir / name).write_bytes(raw)
            self.env[variable] = hashlib.sha256(raw).hexdigest()
        self.env["ARTIFACT_NAME"] = f"risk-snapshot-{run_id}-{attempt}"
        self.env["GITHUB_RUN_ID"] = run_id
        return snapshot

    def _invoke(self, *, success=True, failure=""):
        env = {**self.env, "MOCK_ESCALATION_FAILURE": failure}
        result = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", self.command],
                                cwd=self.root, env=env, capture_output=True, text=True)
        if success:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("Critical escalation failed", result.stderr)
        self.assertFalse((self.root / "escalation-injected").exists())
        return result

    def test_critical_escalation_gate_queue_and_same_run_artifact(self):
        self.assertEqual(self.job["needs"], "assessment")
        self.assertEqual(self.job["if"], "needs.assessment.outputs.risk_level == 'CRITICAL'")
        self.assertEqual(self.job["permissions"], {"issues": "write"})
        self.assertEqual(self.job["concurrency"], {"group": "pmtt-risk-critical-escalation-v1", "queue": "max"})
        download = self.job["steps"][0]
        self.assertEqual(download["uses"], "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333")
        self.assertEqual(download["with"]["name"], "${{ needs.assessment.outputs.artifact_name }}")
        self.assertNotIn("continue-on-error", json.dumps(self.job))
        self.assertNotIn("STATUS_REPORT_PR_TOKEN", json.dumps(self.job))
        self.assertNotIn("actions/checkout", json.dumps(self.job))
        failure_step = next(s for s in self.job["steps"] if s["name"] == "Report escalation failure")
        self.assertIn("cancelled()", failure_step["if"])
        for specs in ((), ((71, "low-risk", False),), ((71, "medium-risk", False),), ((71, "high-risk", False),)):
            with self.subTest(specs=specs):
                self._make_snapshot(specs)
                self._invoke(success=False)  # Defense in depth if script invoked outside the job gate.
                self.assertEqual(self._calls(), [])
        self._make_snapshot()
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 1)

    def test_serialized_callers_retry_material_transitions_and_return_to_prior(self):
        # The YAML fixed queue group provides serialization; successive calls re-read persistent
        # state under that lock. Run identities change without altering equivalent evidence.
        self._make_snapshot()
        self._invoke()
        first = self._state()["issues"][0]
        self.assertIn("Within 2 hours", first["body"])
        self.assertIn("Within 4 hours", first["body"])
        self.assertIn("Within 24 hours", first["body"])
        self.assertNotIn("Executive Briefing** - Required", first["body"])
        self.assertNotIn("@human", first["body"])
        self.assertNotIn("touch escalation-injected", first["body"])
        self._invoke()
        self._make_snapshot(run_id="101", minute=2)
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 2)
        self._make_snapshot(((72, "critical", False),), run_id="102", minute=3)
        self._invoke()
        self._invoke()
        self._make_snapshot(((71, "critical", False),), run_id="103", minute=4)
        self._invoke()
        self.assertEqual([record[0] for record in self._state()["writes"]], ["create", "comment", "comment", "comment"])
        self.assertEqual(self._state()["issues"], [first])
        bodies = [record[2]["body"] for record in self._state()["writes"]]
        self.assertIn("material evidence unchanged", bodies[1])
        self.assertIn("#72", bodies[2])
        self.assertIn("#71", bodies[3])
        self.assertNotIn("- [ ]", bodies[2])
        marker = re.compile(r'"fingerprint":"([0-9a-f]{64})"')
        self.assertEqual(marker.search(bodies[0])[1], marker.search(bodies[3])[1])
        self.assertNotEqual(marker.search(bodies[0])[1], marker.search(bodies[2])[1])
        self._make_snapshot(((74, "critical", False),), run_id="104", minute=2)
        result = self._invoke(success=False)
        self.assertIn("stale", result.stderr)
        self.assertEqual(len(self._state()["writes"]), 4)

    def test_unchanged_assessment_advances_watermark_and_retries_safely(self):
        self._make_snapshot()
        self._invoke()
        self._make_snapshot(run_id="103", minute=3)
        self._invoke(success=False, failure="comment")
        self.assertEqual(len(self._state()["writes"]), 1)
        self._invoke(success=False, failure="comment-response-lost")
        self.assertEqual(len(self._state()["writes"]), 2)
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 2)
        self._make_snapshot(run_id="104", minute=3)
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 2)
        self._make_snapshot(((72, "critical", False),), run_id="102", minute=2)
        self.assertIn("stale", self._invoke(success=False).stderr)
        self._make_snapshot(((72, "critical", False),), run_id="105", minute=3)
        self.assertIn("identical assessment time", self._invoke(success=False).stderr)
        self.assertEqual(len(self._state()["writes"]), 2)
        self._make_snapshot(((72, "critical", False),), run_id="106", minute=4)
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 3)
        self.assertIn("#72", self._state()["writes"][-1][2]["body"])

    def test_executive_strictly_greater_than_thirty(self):
        self._make_snapshot(((71, "critical", False), (72, "low-risk", False)))
        self._invoke()
        self.assertNotIn("Executive Briefing** - Required", self._state()["writes"][0][2]["body"])
        self._make_snapshot(((71, "critical", True),), run_id="101", minute=2)
        self._invoke()
        self.assertIn("Executive Briefing** - Required because score > 30", self._state()["writes"][1][2]["body"])

    def test_paginated_lookup_create_comment_failures_and_uncertain_response_retries(self):
        self._make_snapshot()
        for failure in ("lookup-escalation", "lookup-alert", "invalid-page", "empty-intermediate-page", "create"):
            with self.subTest(failure=failure):
                self._invoke(success=False, failure=failure)
                self.assertEqual(self._state()["writes"], [])
        # A write may succeed remotely even when its response is lost; replay must not double-create.
        self._invoke(success=False, failure="create-response-lost")
        self.assertEqual(len(self._state()["writes"]), 1)
        self._invoke()
        self.assertEqual(len(self._state()["writes"]), 1)
        self._make_snapshot(((72, "critical", False),), run_id="101", minute=2)
        self._invoke(success=False, failure="comments")
        self._invoke(success=False, failure="comment")
        self.assertEqual(len(self._state()["writes"]), 1)
        self._invoke(success=False, failure="comment-response-lost")
        self._invoke()
        self.assertEqual([record[0] for record in self._state()["writes"]], ["create", "comment"])

    def test_human_spoof_legacy_reuse_and_duplicate_generated_rejection(self):
        body = ("# 🚨 CRITICAL PROJECT ALERT\n\n**Alert Time:** Wed Jun 18 15:25:12 UTC 2025\n"
                "**This is an automated alert. Please respond within 2 hours.**")
        legacy = {"number": 81, "state": "open", "title": "🚨 CRITICAL ALERT: Risk Score 195 - Immediate Action Required",
                  "body": body, "created_at": "2025-06-18T15:25:12Z",
                  "labels": [{"name": x} for x in ("critical", "alert", "high-priority")],
                  "user": {"login": "github-actions[bot]", "id": 41898282}}
        human = {**legacy, "number": 82, "body": "<!-- pmtt-risk-escalation:v1 -->",
                 "labels": [{"name": "escalation"}, {"name": "critical"}],
                 "user": {"login": "human", "id": 42}}
        state = self._state()
        state["issues"] = [human, legacy]
        self._save_state(state)
        self._make_snapshot()
        self._invoke()
        state = self._state()
        self.assertEqual([record[:2] for record in state["writes"]], [["comment", 81]])
        self.assertEqual(state["issues"], [human, legacy])
        state["issues"].append({**legacy, "number": 83})
        self._save_state(state)
        self._make_snapshot(((72, "critical", False),), run_id="101", minute=2)
        result = self._invoke(success=False)
        self.assertIn("multiple verified open escalations", result.stderr)
        self.assertEqual(len(self._state()["writes"]), 1)

    def test_bad_artifacts_and_impossible_projection_fail_before_lookup(self):
        self._make_snapshot()
        valid_sha = self.env["SNAPSHOT_SHA256"]
        self.env["SNAPSHOT_SHA256"] = "0" * 64
        self._invoke(success=False)
        self.env["SNAPSHOT_SHA256"] = valid_sha
        (self.snapshot_dir / "risk-metrics.json").unlink()
        self._invoke(success=False)
        valid = self._make_snapshot()
        for invalid_title in ("unsafe\nline", "unsafe\u2028row", "unsafe\u202econtrol"):
            with self.subTest(invalid_title=invalid_title):
                finding = {**valid["findings"][0], "title": invalid_title}
                self._make_snapshot(override={"findings": [finding]})
                self._invoke(success=False)
        for override, metric_override in (
            ({"scope": {**valid["scope"], "unexpected_count": -1}}, None),
            ({"repository": "wrong/repo"}, None),
            ({"run_id": "999"}, None),
            ({"run_attempt": "99"}, None),
            ({"total_risk_score": 35}, None),
            ({"qualifying_count": 2}, None),
            ({"risk_level": "HIGH"}, None),
            ({"assessment_status": "NO_QUALIFYING_FINDINGS"}, None),
            ({"next_assessment_at": "2027-01-05T10:00:00Z"}, None),
            (None, {"qualifying_issue_numbers": [999]}),
        ):
            with self.subTest(override=override, metrics=metric_override):
                self._make_snapshot(override=override, metric_override=metric_override)
                self._invoke(success=False)
        self.assertEqual(self._calls(), [])
        self.assertEqual(self._state()["writes"], [])

# Reporter-specific regression tests; extracted workflow scripts run with fixture artifacts only.
class RiskReportConsumerTests(unittest.TestCase):
    """Exercise the actual scheduled, register-only and report-only scripts."""

    def setUp(self):
        self.root = ROOT
        directory = self.root / ".github" / "workflows"
        self.main = yaml.safe_load((directory / "risk-management.yml").read_text())
        self.manual = yaml.safe_load((directory / "risk-management-report.yml").read_text())
        self.wrapper = yaml.safe_load((directory / "risk-management-register.yml").read_text())
        self.register_job = self.main["jobs"]["risk-management"]
        self.manual_job = self.manual["jobs"]["report"]
        self.register_run = next(x["run"] for x in self.register_job["steps"] if x.get("id") == "render")
        self.manual_run = next(x["run"] for x in self.manual_job["steps"] if x.get("id") == "render")
        self.commit_run = next(x["run"] for x in self.register_job["steps"] if x.get("id") == "commit")

    def snapshot(self, variant="high"):
        row = {"number": 3, "title": "ordinary issue", "created_at": "2026-12-29T09:00:00Z",
               "severity": "high-risk", "blocker": False, "unclassified": False,
               "severity_conflict": False, "score": 15}
        if variant == "empty":
            findings, score, high, unknown, band, status = [], 0, 0, 0, "LOW", "NO_QUALIFYING_FINDINGS"
        elif variant == "unclassified":
            row.update(severity=None, unclassified=True, score=0)
            findings, score, high, unknown, band, status = [row], 0, 0, 1, "LOW", "NEEDS_TRIAGE"
        else:
            findings, score, high, unknown, band, status = [row], 15, 1, 0, "HIGH", "FINDINGS_PRESENT"
            if variant == "hostile":
                row["title"] = '# fake $(touch injected) <script> @user [fake](https://evil.invalid)\n${{ forged }}'
        return {
            "schema_version": 2, "repository": "test/repo", "run_id": "123", "run_attempt": "1",
            "scan_started_at": "2026-12-29T10:00:00Z", "assessment_date": "2026-12-29T10:00:55Z",
            "next_assessment_at": "2027-01-01T10:00:00Z",
            "total_risk_score": score, "risk_level": band, "assessment_status": status,
            "qualifying_count": len(findings), "unclassified_count": unknown, "severity_conflict_count": 0,
            "risk_breakdown": {"critical_risks": 0, "high_risks": high, "medium_risks": 0, "low_risks": 0, "blockers": 0},
            "score_breakdown": {"critical_score": 0, "high_score": score, "medium_score": 0, "low_score": 0, "blocker_score": 0},
            "thresholds": {"critical_threshold": 20, "high_threshold": 15, "medium_threshold": 10},
            "scope": {"open_issues_scanned": len(findings), "excluded_prs": 0, "excluded_closed": 0,
                      "duplicate_observations": 0, "excluded_generated": 0, "ambiguous_generated_count": 0},
            "findings": findings,
        }

    def setup_artifact(self, directory, snapshot, metrics=None):
        artifacts = directory / "artifacts"
        artifacts.mkdir()
        path = artifacts / "risk-snapshot.json"
        path.write_text(json.dumps(snapshot, sort_keys=True))
        metric = artifacts / "risk-metrics.json"
        if metrics is None:
            metrics = {k: v for k, v in snapshot.items() if k != "findings"}
            metrics["qualifying_issue_numbers"] = [row["number"] for row in snapshot["findings"]]
        metric.write_text(json.dumps(metrics, sort_keys=True))
        env = dict(os.environ, RISK_SNAPSHOT_DIR=str(artifacts),
                   SNAPSHOT_SHA256=hashlib.sha256(path.read_bytes()).hexdigest(),
                   METRICS_SHA256=hashlib.sha256(metric.read_bytes()).hexdigest(),
                   EXPECTED_ARTIFACT_NAME="risk-snapshot-123-1", GITHUB_REPOSITORY="test/repo",
                   GITHUB_RUN_ID="123", GITHUB_OUTPUT=str(directory / "output"), INCLUDE_METRICS="true")
        return env, path, metric

    @staticmethod
    def invoke(script, directory, env):
        return subprocess.run(["bash", "-ec", script], cwd=directory, env=env, capture_output=True, text=True)

    @staticmethod
    def targets(directory):
        return (directory / "docs/risk-management/risk-register.md",
                directory / "metrics/risk-data/risk-metrics-2026-12-29.json")

    def test_scheduled_register_and_manual_metrics_parity(self):
        rendered = []
        for script, include, expect_register, expect_metrics in (
            (self.register_run, "true", True, True),
            (self.register_run, "false", True, False),
            (self.manual_run, "true", False, True),
        ):
            with self.subTest(include=include, register=expect_register), tempfile.TemporaryDirectory() as temp:
                directory = Path(temp)
                env, _, metric = self.setup_artifact(directory, self.snapshot())
                env["INCLUDE_METRICS"] = include
                result = self.invoke(script, directory, env)
                self.assertEqual(result.returncode, 0, result.stderr)
                register, report = self.targets(directory)
                self.assertEqual(register.exists(), expect_register)
                self.assertEqual(report.exists(), expect_metrics)
                if expect_register:
                    text = register.read_text()
                    self.assertIn("2027-01-01T10:00:00Z", text)
                    self.assertIn("Human assessment/action within 24 hours", text)
                    self.assertIn("mitigation planning within 48 hours", text)
                    self.assertIn("| High | 1 | 15 |", text)
                    self.assertNotIn("Manageable", text)
                    rendered.append(text)
                if expect_metrics:
                    self.assertEqual(report.read_bytes(), metric.read_bytes())
                self.assertIn("assessment_date=2026-12-29", (directory / "output").read_text())
        self.assertEqual(rendered[0], rendered[1])

    def test_zero_and_unclassified_distinct_and_hostile_data(self):
        for variant in ("empty", "unclassified", "hostile"):
            with self.subTest(variant=variant), tempfile.TemporaryDirectory() as temp:
                directory = Path(temp)
                env, _, _ = self.setup_artifact(directory, self.snapshot(variant))
                result = self.invoke(self.register_run, directory, env)
                self.assertEqual(result.returncode, 0, result.stderr)
                register, _ = self.targets(directory)
                text = register.read_text()
                if variant == "empty":
                    self.assertIn("NO_QUALIFYING_FINDINGS", text)
                    self.assertIn("does not establish absence of project risk", text)
                    self.assertNotIn("All identified risks have been resolved", text)
                elif variant == "unclassified":
                    self.assertIn("NEEDS_TRIAGE", text)
                    self.assertIn("known subtotal 0", text)
                    self.assertIn("LOW score band is provisional", text)
                    self.assertIn("https://github.com/test/repo/issues/3", text)
                    self.assertNotIn("No qualifying open risk findings", text)
                else:
                    self.assertFalse((directory / "injected").exists())
                    for unsafe in ("<script>", "@user", "[fake](https://evil.invalid)", "${{ forged }}"):
                        self.assertNotIn(unsafe, text)
                    self.assertIn("https://github.com/test/repo/issues/3", text)

    def test_invalid_artifacts_fail_before_writes_in_both_consumers(self):
        for script in (self.register_run, self.manual_run):
            for defect in ("digest", "missing", "repo", "run", "identity", "arithmetic",
                           "date", "projection", "wrong_type", "schema"):
                with self.subTest(defect=defect, main=script is self.register_run), tempfile.TemporaryDirectory() as temp:
                    directory = Path(temp)
                    snapshot = self.snapshot()
                    metric = None
                    if defect == "repo":
                        snapshot["repository"] = "other/repo"
                    elif defect == "run":
                        snapshot["run_id"] = "321"
                    elif defect == "arithmetic":
                        snapshot["total_risk_score"] = 14
                    elif defect == "date":
                        snapshot["next_assessment_at"] = "2027-01-05T10:00:00Z"
                    elif defect == "wrong_type":
                        snapshot["risk_breakdown"]["high_risks"] = True
                    elif defect == "schema":
                        snapshot["schema_version"] = 1
                    elif defect == "projection":
                        metric = {k: v for k, v in snapshot.items() if k != "findings"}
                        metric["qualifying_issue_numbers"] = [4]
                    env, path, _ = self.setup_artifact(directory, snapshot, metric)
                    if defect == "digest":
                        env["SNAPSHOT_SHA256"] = "0" * 64
                    elif defect == "missing":
                        path.unlink()
                    elif defect == "identity":
                        env["EXPECTED_ARTIFACT_NAME"] = "risk-snapshot-456-1"
                    result = self.invoke(script, directory, env)
                    self.assertNotEqual(result.returncode, 0, defect)
                    self.assertFalse(any(path.exists() for path in self.targets(directory)))
                    self.assertFalse((directory / "output").exists())

    def test_historical_metrics_not_overwritten(self):
        for script in (self.register_run, self.manual_run):
            with tempfile.TemporaryDirectory() as temp:
                directory = Path(temp)
                env, _, _ = self.setup_artifact(directory, self.snapshot())
                register, metric = self.targets(directory)
                metric.parent.mkdir(parents=True)
                metric.write_text("historical")
                result = self.invoke(script, directory, env)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(metric.read_text(), "historical")
                self.assertFalse(register.exists())

    def test_modes_permissions_and_review_controls(self):
        triggers = self.main[True] if True in self.main else self.main["on"]
        self.assertEqual(triggers["issues"]["types"], ["opened", "edited", "labeled"])
        self.assertEqual(triggers["schedule"], [{"cron": "0 10 * * 2,5"}])
        self.assertIn("workflow_dispatch", triggers)
        self.assertEqual(self.register_job["if"], "github.event_name == 'schedule' || inputs.update_register")
        self.assertEqual(self.main["jobs"]["assessment"]["permissions"], {"issues": "write"})
        self.assertEqual(self.manual["jobs"]["assessment"]["permissions"], {"issues": "write"})
        self.assertEqual(self.register_job["needs"], "assessment")
        self.assertEqual(self.manual_job["needs"], "assessment")
        self.assertEqual(self.register_job["permissions"], {"contents": "write", "issues": "read", "pull-requests": "write"})
        self.assertEqual(self.manual_job["permissions"], {})
        for job in (self.register_job, self.manual_job):
            downloads = [s for s in job["steps"] if s.get("uses", "").startswith("actions/download-artifact@")]
            self.assertEqual(len(downloads), 1)
            self.assertEqual(downloads[0]["uses"].split()[0], "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333")
            self.assertEqual(downloads[0]["with"]["name"], "${{ needs.assessment.outputs.artifact_name }}")
            self.assertNotIn("gh issue list", "\n".join(s.get("run", "") for s in job["steps"]))
        self.assertFalse(any(s.get("uses", "").startswith("actions/checkout") for s in self.manual_job["steps"]))
        upload = next(s for s in self.manual_job["steps"] if s.get("uses", "").startswith("actions/upload-artifact"))
        self.assertEqual(upload["with"]["retention-days"], 14)
        self.assertEqual(upload["with"]["if-no-files-found"], "error")
        self.assertIn("STATUS_REPORT_PR_TOKEN", json.dumps(self.register_job))
        self.assertNotIn("STATUS_REPORT_PR_TOKEN", json.dumps(self.manual_job))
        propose = next(s for s in self.register_job["steps"] if "Propose Risk Report" in s.get("name", ""))
        self.assertIn("pulls.create", propose["with"]["script"])
        self.assertNotIn("pulls.merge", propose["with"]["script"])
        self.assertTrue(any(j.get("with", {}).get("update_register") is True for j in self.wrapper["jobs"].values()))

    def test_git_stage_and_push_exact_paths_only(self):
        for include, changed in (("true", True), ("false", True), ("true", False)):
            with self.subTest(include=include, changed=changed), tempfile.TemporaryDirectory() as temp:
                directory = Path(temp)
                bin_dir = directory / "bin"
                bin_dir.mkdir()
                command = bin_dir / "git"
                command.write_text(
                    "#!/usr/bin/env python3\nimport json, os, sys\n"
                    "with open(os.environ['MOCK_GIT_LOG'], 'a') as f: f.write(json.dumps(sys.argv[1:])+'\\n')\n"
                    "if sys.argv[1:]==['diff','--staged','--quiet']: sys.exit(int(os.environ['MOCK_CHANGED']))\n")
                command.chmod(0o755)
                log = directory / "git-log"
                env = dict(os.environ, PATH=str(bin_dir)+":"+os.environ["PATH"],
                           MOCK_GIT_LOG=str(log), MOCK_CHANGED=str(int(changed)),
                           GITHUB_OUTPUT=str(directory / "output"), INCLUDE_METRICS=include,
                           ASSESSMENT_DATE="2026-12-29", RISK_SCORE="15", RISK_LEVEL="HIGH",
                           RISK_REPORT_BRANCH="risk-report-123")
                result = self.invoke(self.commit_run, directory, env)
                self.assertEqual(result.returncode, 0, result.stderr)
                commands = [json.loads(line) for line in log.read_text().splitlines()]
                added = [argv for argv in commands if argv[0] == "add"]
                expected = [["add", "--", "docs/risk-management/risk-register.md"]]
                if include == "true":
                    expected.append(["add", "--", "metrics/risk-data/risk-metrics-2026-12-29.json"])
                self.assertEqual(added, expected)
                pushes = [argv for argv in commands if argv[0] == "push"]
                self.assertEqual(pushes, [["push", "--force", "origin", "HEAD:refs/heads/risk-report-123"]] if changed else [])
                self.assertIn(f"changed={str(changed).lower()}", (directory / "output").read_text())

# Actual producer-to-consumer contract: one assessment, unchanged artifact bytes.
class RiskWorkflowArtifactIntegrationTests(unittest.TestCase):
    """Run real workflow scripts through one mock API inventory and same-artifact transfer."""

    @classmethod
    def setUpClass(cls):
        root = ROOT
        directory = root / ".github/workflows"
        engine = yaml.safe_load((directory / "risk-management-assessment.yml").read_text())
        register = yaml.safe_load((directory / "risk-management.yml").read_text())
        manual = yaml.safe_load((directory / "risk-management-report.yml").read_text())
        cls.producer = next(step["run"] for step in engine["jobs"]["assessment"]["steps"]
                            if step.get("id") == "risk-analysis")
        cls.summary = next(step["run"] for step in engine["jobs"]["assessment"]["steps"]
                           if step.get("name") == "Risk summary")
        cls.escalation_gate = engine["jobs"]["escalation"]["if"]
        cls.escalation = next(step["run"] for step in engine["jobs"]["escalation"]["steps"]
                              if step.get("name") == "Reconcile critical risk escalation")
        cls.register = next(step["run"] for step in register["jobs"]["risk-management"]["steps"]
                            if step.get("id") == "render")
        cls.manual = next(step["run"] for step in manual["jobs"]["report"]["steps"]
                          if step.get("id") == "render")

    @staticmethod
    def issue(number, names):
        return {"number": number, "state": "open", "title": f"Fixture finding {number}",
                "created_at": "2026-12-29T09:00:00Z", "body": None, "user": None,
                "labels": [{"name": name} for name in names]}

    def invoke(self, script, directory, env, *, success=True):
        result = subprocess.run(["bash","-eo","pipefail","-c",script], cwd=directory,
                                           env=env, capture_output=True, text=True, timeout=20)
        if success:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertNotIn("fixture-private-token", result.stdout + result.stderr)
        return result

    def run_contract(self, rows, *, score, status, ids):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            mock = bin_dir / "gh"
            # All GitHub invocations are recorded. The mock rejects any call not
            # explicitly allowed for that phase; reporting may not call gh at all.
            mock.write_text("""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
phase = os.environ["INTEGRATION_PHASE"]
with Path(os.environ["INTEGRATION_CALLS"]).open("a") as stream:
    stream.write(json.dumps([phase, args]) + "\\n")
labels = ["critical","high-risk","medium-risk","low-risk","risk","🟡 At Risk","alert",
          "blocker","escalation","type:operational","high-priority"]
base = "repos/{owner}/{repo}/issues"
if phase == "producer":
    if args == ["api","--paginate","--slurp","repos/{owner}/{repo}/labels?per_page=100"]:
        print(json.dumps([[{"name":name} for name in labels]]))
    elif args == ["api","--paginate","--slurp",base+"?state=open&per_page=100&sort=created&direction=asc"]:
        print(Path(os.environ["INTEGRATION_ROWS"]).read_text())
    else:
        raise AssertionError("Assessment used an unexpected endpoint or write")
elif phase == "escalation":
    if args in (["api","--paginate","--slurp",base+"?state=open&labels=escalation&per_page=100&sort=created&direction=asc"],
                ["api","--paginate","--slurp",base+"?state=open&labels=alert&per_page=100&sort=created&direction=asc"]):
        print("[[]]")
    elif args == ["api","--method","POST",base,"--input","-"]:
        request = json.load(sys.stdin)
        Path(os.environ["INTEGRATION_CREATED"]).write_text(json.dumps(request))
        print('{"number":901}')
    else:
        raise AssertionError("Escalation requeried risk inventory or used unexpected API")
else:
    raise AssertionError("A reporting consumer attempted an API query/write")
""", encoding="utf-8")
            mock.chmod(0o700)
            inventory = root / "inventory.json"
            inventory.write_text(json.dumps([rows]),encoding="utf-8")
            calls = root / "calls.jsonl"
            artifact = root / "artifact"
            outputs = root / "producer-outputs"
            summary = root / "summary.md"
            created = root / "escalation-created.json"
            env = {**os.environ, "PATH":str(bin_dir)+os.pathsep+os.environ["PATH"],
                   "GH_REPO":"fixture-owner/fixture-repo", "GITHUB_REPOSITORY":"fixture-owner/fixture-repo",
                   "GITHUB_RUN_ID":"4242", "GITHUB_RUN_ATTEMPT":"3", "GH_TOKEN":"fixture-private-token",
                   "RISK_SNAPSHOT_DIR":str(artifact), "GITHUB_OUTPUT":str(outputs),
                   "GITHUB_STEP_SUMMARY":str(summary), "INTEGRATION_PHASE":"producer",
                   "INTEGRATION_ROWS":str(inventory), "INTEGRATION_CALLS":str(calls),
                   "INTEGRATION_CREATED":str(created), "CRITICAL_RISK_THRESHOLD":"20",
                   "HIGH_RISK_THRESHOLD":"15", "MEDIUM_RISK_THRESHOLD":"10"}
            self.invoke(self.producer, root, env)
            self.invoke(self.summary, root, env)
            actual = {path.name:path.read_bytes() for path in artifact.iterdir()}
            self.assertEqual(set(actual), {"risk-snapshot.json","risk-metrics.json"})
            values = dict(line.split("=",1) for line in outputs.read_text().splitlines())
            snapshot = json.loads(actual["risk-snapshot.json"])
            metrics = json.loads(actual["risk-metrics.json"])
            self.assertEqual(snapshot["total_risk_score"], score)
            self.assertEqual(snapshot["assessment_status"], status)
            self.assertEqual(metrics["qualifying_issue_numbers"], ids)
            self.assertEqual([item["number"] for item in snapshot["findings"]], ids)
            self.assertEqual(values["artifact_name"], "risk-snapshot-4242-3")
            self.assertEqual(values["snapshot_sha256"], hashlib.sha256(actual["risk-snapshot.json"]).hexdigest())
            self.assertEqual(values["metrics_sha256"], hashlib.sha256(actual["risk-metrics.json"]).hexdigest())
            self.assertEqual(snapshot["assessment_date"],values["assessment_date"])
            self.assertEqual(snapshot["next_assessment_at"],values["next_assessment_at"])
            self.assertEqual(self.escalation_gate, "needs.assessment.outputs.risk_level == 'CRITICAL'")
            consumer = {**env, "ARTIFACT_NAME":values["artifact_name"],
                        "EXPECTED_ARTIFACT_NAME":values["artifact_name"],
                        "SNAPSHOT_SHA256":values["snapshot_sha256"],
                        "METRICS_SHA256":values["metrics_sha256"],
                        # Simulate downstream-only retry with original artifact name.
                        "GITHUB_RUN_ATTEMPT":"99"}
            escalation_env = {**consumer, "INTEGRATION_PHASE":"escalation"}
            is_critical = snapshot["risk_level"] == "CRITICAL"
            if is_critical:
                self.invoke(self.escalation, root, escalation_env)
                payload = json.loads(created.read_text())
                self.assertEqual(payload["labels"], ["type:operational","critical","risk","escalation","high-priority"])
                body = payload["body"]
                for expected in (f"**Risk Assessment Date (UTC):** {snapshot['assessment_date']}",
                                 f"**Total Risk Score (known label-derived subtotal):** {score}",
                                 f"**Assessment Status:** {status}", snapshot["next_assessment_at"],
                                 f"**Qualifying open issues:** {len(ids)}", "Within 2 hours", "Within 4 hours",
                                 "Within 24 hours"):
                    self.assertIn(expected,body)
                self.assertEqual("Executive Briefing** - Required" in body,score>30)
                for item in snapshot["findings"]:
                    self.assertIn(f"#{item['number']}:",body)
                for name in ("critical","high","medium","low"):
                    self.assertIn(f"**{name.title()} Risks:** {snapshot['risk_breakdown'][name+'_risks']} "
                                  f"(Score: {snapshot['score_breakdown'][name+'_score']})",body)
                self.assertIn(f"**Blockers:** {snapshot['risk_breakdown']['blockers']} "
                              f"(Score: {snapshot['score_breakdown']['blocker_score']}; independent modifier)",body)
            else:
                # Workflow gate would skip this job. The real script also rejects
                # invocation with a noncritical snapshot before any API call.
                self.invoke(self.escalation, root, escalation_env,success=False)
                self.assertFalse(created.exists())

            day = snapshot["assessment_date"][:10]
            relative_metric = Path("metrics/risk-data") / f"risk-metrics-{day}.json"
            relative_register = Path("docs/risk-management/risk-register.md")
            contents = []
            for mode, script, include_metrics, expect_register, expect_metric in (
                ("schedule",self.register,"true",True,True),
                ("register-only",self.register,"false",True,False),
                ("manual-report",self.manual,"true",False,True),
            ):
                destination = root / mode
                destination.mkdir()
                ce = {**consumer,"INTEGRATION_PHASE":mode,"INCLUDE_METRICS":include_metrics,
                      "GITHUB_OUTPUT":str(destination/"output")}
                self.invoke(script,destination,ce)
                report = destination / relative_register
                metric = destination / relative_metric
                self.assertEqual(report.exists(),expect_register)
                self.assertEqual(metric.exists(),expect_metric)
                if expect_metric:
                    self.assertEqual(metric.read_bytes(),actual["risk-metrics.json"])
                if expect_register:
                    report_text = report.read_text()
                    contents.append(report_text)
                    for expected in (f"**Assessment date (UTC):** {snapshot['assessment_date']}",
                                     f"**Total Risk Score (known subtotal):** {score}",
                                     f"**Assessment status:** {status}", snapshot["next_assessment_at"]):
                        self.assertIn(expected,report_text)
                    for key in ("critical","high","medium","low"):
                        self.assertIn(f"| {key.title()} | {snapshot['risk_breakdown'][key+'_risks']} | "
                                      f"{snapshot['score_breakdown'][key+'_score']} |",report_text)
                    self.assertIn(f"| Blocker modifier | {snapshot['risk_breakdown']['blockers']} | "
                                  f"{snapshot['score_breakdown']['blocker_score']} |",report_text)
                    for number in ids:
                        self.assertIn(f"https://github.com/fixture-owner/fixture-repo/issues/{number}",report_text)
                    if status == "NO_QUALIFYING_FINDINGS":
                        self.assertIn("does not establish absence of project risk",report_text)
                    elif status == "NEEDS_TRIAGE":
                        self.assertIn("score band is provisional",report_text)
                        self.assertNotIn("No qualifying open risk findings",report_text)
            self.assertEqual(contents[0],contents[1])
            self.assertEqual({p.name:p.read_bytes() for p in artifact.iterdir()},actual)
            records = [json.loads(line) for line in calls.read_text().splitlines()]
            expected = [
                ["producer",["api","--paginate","--slurp","repos/{owner}/{repo}/labels?per_page=100"]],
                ["producer",["api","--paginate","--slurp","repos/{owner}/{repo}/issues?state=open&per_page=100&sort=created&direction=asc"]],
            ]
            if is_critical:
                expected.extend([
                    ["escalation",["api","--paginate","--slurp","repos/{owner}/{repo}/issues?state=open&labels=escalation&per_page=100&sort=created&direction=asc"]],
                    ["escalation",["api","--paginate","--slurp","repos/{owner}/{repo}/issues?state=open&labels=alert&per_page=100&sort=created&direction=asc"]],
                    ["escalation",["api","--method","POST","repos/{owner}/{repo}/issues","--input","-"]],
                ])
            self.assertEqual(records,expected)
            self.assertIn(snapshot["assessment_status"],summary.read_text())
            self.assertIn(snapshot["assessment_date"],summary.read_text())
            self.assertIn(snapshot["next_assessment_at"],summary.read_text())

    def test_mixed_critical_same_artifact_through_all_consumers(self):
        self.run_contract([
            self.issue(10,["critical","low-risk","blocker"]),
            self.issue(11,["high-risk"]), self.issue(12,["medium-risk"]),
            self.issue(13,["low-risk"]), self.issue(14,["risk"]),
            self.issue(15,["priority-high","bug"]),
        ], score=65,status="NEEDS_TRIAGE",ids=[10,11,12,13,14])

    def test_no_findings_same_artifact_skips_escalation(self):
        self.run_contract([self.issue(20,["bug","type:bug","priority-high"])],
                          score=0,status="NO_QUALIFYING_FINDINGS",ids=[])

    def test_unclassified_only_same_artifact_visible_without_escalation(self):
        self.run_contract([self.issue(30,["🟡 At Risk"])],
                          score=0,status="NEEDS_TRIAGE",ids=[30])

if __name__ == "__main__":
    unittest.main()
