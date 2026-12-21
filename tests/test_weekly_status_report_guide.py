#!/usr/bin/env python3
"""Local deterministic reference model vs independently enumerated fixture oracle.
Not a Power Automate emulator, connector integration test or claim of runtime support.
"""
import json
from datetime import datetime, timedelta
from math import isclose
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests/fixtures/weekly-status-report-issue-59.json"
GUIDE = ROOT / "integration_guides/power_automate/weekly-status-report-flow.md"
def utc(value):
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("Not normalized UTC timestamp")
    return datetime.fromisoformat(value.replace("Z","+00:00"))

def valid(value): return {"quality":"valid","value":value}
def unavailable(): return {"quality":"unavailable","value":None}
def not_assessed(): return {"quality":"not_assessed","value":None}
TASK_STATES={"Not Started","In Progress","Blocked","Completed","Cancelled"}

def population(source, p, kind, scope):
    # The external acquisition quality gate is injected; this does not simulate retrieval.
    if source["quality"]!="valid" or not isinstance(source["rows"],list):
        return None
    result={}
    for row in source["rows"]:
        if not isinstance(row,dict) or not row.get("projectId"):
            return None
        if row["projectId"]!=p:
            continue
        if kind=="tasks":
            if not row.get("scopeRevision"): return None
            if row["scopeRevision"]!=scope: continue
        ident=row.get("id")
        if not isinstance(ident,str) or not ident.strip(): return None
        if row.get("status") not in (TASK_STATES if kind=="tasks" else {"Open","Closed"}):
            return None
        if ident in result and result[ident]!=row: return None
        result[ident]=row
    return list(result.values())

def calculate(case, cfg):
    asof=utc(cfg["reportAsOfUtc"]); start=asof-timedelta(days=7); end=asof+timedelta(days=7)
    assert start==utc(cfg["periodStartUtc"]) and end==utc(cfg["dueWindowEndUtc"])
    p,scope=cfg["projectId"],cfg["scopeRevision"]
    ts,rs,is_=(population(case["sources"][k],p,k,scope) for k in ("tasks","risks","issues"))
    keys=("totalTasks","completedTasks","taskCompletionPct","upcomingTasks","overdueTasks","unscheduledTasks","openRisks","openHighImpactRisks","openIssues","newIssues")
    metrics={k:unavailable() for k in keys}
    lists={k:None for k in ("upcomingTasks","overdueTasks","unscheduledTasks","openHighImpactRisks","newIssues","openIssues")}
    def record(k, rows):
        metrics[k]=valid(len(rows))
        if k in lists: lists[k]=sorted(row["id"] for row in rows)
    if ts is not None:
        eligible=[row for row in ts if row["status"]!="Cancelled"]
        complete=[row for row in eligible if row["status"]=="Completed"]
        unfinished=[row for row in eligible if row["status"]!="Completed"]
        metrics.update(totalTasks=valid(len(eligible)), completedTasks=valid(len(complete)),
                       taskCompletionPct=valid(100*len(complete)/len(eligible)) if eligible else not_assessed())
        try:
            due=[(row,utc(row["dueAt"]) if row["dueAt"] is not None else None) for row in unfinished]
        except (KeyError,ValueError,TypeError):
            pass
        else:
            record("upcomingTasks",[row for row,d in due if d is not None and asof<=d<end])
            record("overdueTasks",[row for row,d in due if d is not None and d<asof])
            record("unscheduledTasks",[row for row,d in due if d is None])
    if rs is not None:
        open_r=[row for row in rs if row["status"]=="Open"]
        record("openRisks",open_r)
        if all(row.get("impact") in {"Low","Medium","High"} for row in open_r):
            record("openHighImpactRisks",[row for row in open_r if row["impact"]=="High"])
    if is_ is not None:
        record("openIssues",[row for row in is_ if row["status"]=="Open"])
        try:
            created=[(row,utc(row["createdAt"])) for row in is_]
            if any(d>asof for row,d in created): raise ValueError("Future timestamp")
        except (ValueError,KeyError,TypeError):
            pass
        else:
            record("newIssues",[row for row,d in created if start<=d<asof])
    c,n,pct=(metrics[k] for k in ("completedTasks","totalTasks","taskCompletionPct"))
    if pct["quality"]=="valid":
        summary=f"{c['value']} of {n['value']} eligible tasks ({pct['value']:.1f}%)"
    elif pct["quality"]=="not_assessed":
        summary="0 of 0 eligible tasks; not assessed (no eligible tasks)"
    else: summary="Unavailable — task population not verified"
    return metrics,lists,summary,"not_assessed"  # no health-policy evaluation in this slice


class WeeklyStatusReportGuideTests(unittest.TestCase):
    """Reference-model and source-contract checks; not connector execution."""

    def test_synthetic_oracle(self):
        cfg = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.assertIsNone(cfg["healthPolicy"])
        ids = [case["id"] for case in cfg["cases"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertTrue(set(f"F{n:02}" for n in range(1, 25)).issubset(ids))
        for case in cfg["cases"]:
            with self.subTest(case=case["id"], reason=case["reason"]):
                metrics, lists, summary, health = calculate(case, cfg)
                self.assertEqual(set(metrics), set(case["expected"]))
                for key, expected in case["expected"].items():
                    actual = metrics[key]
                    self.assertEqual(actual["quality"], expected["quality"], key)
                    a, e = actual["value"], expected["value"]
                    if isinstance(e, float):
                        self.assertIsInstance(a, (float, int), key)
                        self.assertTrue(isclose(a, e, rel_tol=1e-12, abs_tol=1e-12), key)
                    else:
                        self.assertEqual(a, e, key)
                self.assertEqual(lists, case["expectedLists"])
                self.assertEqual(health, case["expectedHealth"])
                if "expectedTaskSummary" in case:
                    self.assertEqual(summary, case["expectedTaskSummary"])
                if "expectedTaskSummaryPrefix" in case:
                    self.assertTrue(summary.startswith(case["expectedTaskSummaryPrefix"]))

    def setUp(self):
        self.guide = GUIDE.read_text(encoding="utf-8")

    def section(self, start, end):
        self.assertIn(start, self.guide)
        self.assertIn(end, self.guide)
        return self.guide.split(start, 1)[1].split(end, 1)[0]

    def test_task_population_is_independent_of_deadline_views(self):
        acquisition = self.section("### Step 3: Collect Status Data", "### Step 4: Calculate Metrics")
        self.assertNotIn("Status ne 'Completed' and DueDate", acquisition)
        for row in (
            "| Eligible_Tasks | Validated approved-scope tasks |",
            "| Completed_Tasks | Eligible_Tasks |",
            "| Unfinished_Tasks | Eligible_Tasks |",
            "| Upcoming_Tasks | Dated_Unfinished_Tasks | cutoff <= dueAt < cutoff + 7 days |",
            "| Overdue_Tasks | Dated_Unfinished_Tasks |",
            "| Unscheduled_Tasks | Unfinished_Tasks |",
        ):
            self.assertIn(row, acquisition)
        calc = self.section("### Step 4: Calculate Metrics", "### Step 5: Build Report HTML")
        for key, source in (("totalTasks", "Eligible_Tasks"), ("completedTasks", "Completed_Tasks")):
            self.assertIn(f"| {key} | `length(body('{source}'))` |", calc)
        self.assertIn("greater(outputs('Eligible_Count'), 0)", calc)
        self.assertIn("mul(div(float(outputs('Completed_Count')), float(outputs('Eligible_Count'))), 100)", calc)

    def test_risk_and_issue_subsets_remain_distinct(self):
        calc = self.section("### Step 4: Calculate Metrics", "### Step 5: Build Report HTML")
        for key, source in (
            ("openRisks", "Open_Risks"),
            ("openHighImpactRisks", "Open_High_Impact_Risks"),
            ("openIssues", "Open_Issues"),
            ("newIssues", "New_Issues"),
        ):
            self.assertIn(f"| {key} | `length(body('{source}'))` |", calc)
        issue = self.section("#### 3.3 Get Issue Summary", "#### 3.4 Data quality and action sequencing")
        self.assertIn("including issues subsequently closed", issue)
        self.assertIn("[PeriodStartUtc, ReportAsOfUtc)", issue)

    def test_output_contract_never_revives_legacy_metric_or_health_threshold(self):
        for old in ("progressPercentage", "Overall Progress", "greater(outputs('Calculate_Progress')"):
            self.assertNotIn(old, self.guide)
        for required in ("unvalidated instructional walkthrough", "not_assessed", "unavailable",
                         "Not assessed — approved health rules not configured",
                         "Project health:", "Open risks (all impacts)",
                         "Open high-impact risks", "Open issues (all ages)",
                         "Issues created in reporting period (all statuses)",
                         "No universal RAG thresholds", "Do not reuse the existing OverallProgress or NewIssues"):
            self.assertIn(required, self.guide)
        # The fixture link and command themselves must reference the tracked artifacts.
        links = re.findall(r"\[fixture oracle\]\(([^)]+)\)", self.guide)
        self.assertEqual(len(links), 1)
        self.assertEqual((GUIDE.parent / links[0]).resolve(), FIXTURE.resolve())
        self.assertIn("python3 -m unittest tests.test_weekly_status_report_guide -v", self.guide)


if __name__ == "__main__":
    unittest.main()
