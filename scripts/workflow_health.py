"""Assess workflow health only from a reconciled, bounded GitHub Actions inventory."""

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from statistics import mean

MAX_SEARCH_RESULTS = 1000
MAX_RESPONSE_BYTES = 64 * 1024 * 1024
CATEGORIES = (
    ("security", ("security", "sast", "dependency", "vulnerability", "audit"), 0.30),
    ("quality", ("quality", "test", "lint", "check"), 0.25),
    ("infrastructure", ("infra", "terraform", "deploy", "build"), 0.20),
    ("monitoring", ("health", "monitor", "alert"), 0.15),
    ("other", (), 0.10),
)
ADVERSE = {"failure", "timed_out", "startup_failure", "action_required", "stale"}
UNSCORED = {"cancelled", "neutral", "skipped"}
PENDING = {"queued", "in_progress", "requested", "waiting", "pending"}


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Missing workflow timestamp")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("Workflow timestamp is missing its timezone")
    return result.astimezone(timezone.utc)


def category(run):
    # Rule priority assigns each run once, including overlapping workflow names.
    label = " ".join(str(run.get(key) or "").lower() for key in ("name", "path"))
    return next(name for name, words, _ in CATEGORIES
                if not words or any(word in label for word in words))


def runtime_minutes(run):
    try:
        duration = (timestamp(run.get("updated_at")) - timestamp(run.get("run_started_at"))).total_seconds()
    except (ValueError, TypeError):
        return None
    return duration / 60 if duration >= 0 else None


def analyze(pages, start, end):
    if not isinstance(pages, list) or not 1 <= len(pages) <= 10:
        raise ValueError("Invalid or unbounded workflow page inventory")
    if start >= end:
        raise ValueError("Invalid monitoring window")
    declared_counts, seen, reasons = set(), {}, set()
    for page in pages:
        if not isinstance(page, dict) or type(page.get("total_count")) is not int:
            raise ValueError("Missing workflow result count")
        total = page["total_count"]
        rows = page.get("workflow_runs")
        if total < 0 or not isinstance(rows, list) or len(rows) > 100:
            raise ValueError("Invalid workflow page")
        declared_counts.add(total)
        for run in rows:
            if not isinstance(run, dict) or type(run.get("id")) is not int or run["id"] <= 0:
                raise ValueError("Missing workflow run identity")
            ident = run["id"]
            if ident in seen:
                reasons.add("Duplicate run identities returned during pagination.")
                continue
            created = timestamp(run.get("created_at"))
            if not start <= created <= end:
                reasons.add("API returned a run outside the requested time window.")
                continue
            seen[ident] = run
    declared = max(declared_counts)
    if len(declared_counts) != 1:
        reasons.add("API total count changed across pages.")
    if declared >= MAX_SEARCH_RESULTS:
        reasons.add("Search reached the API result ceiling; complete coverage cannot be established.")
    if len(seen) != declared:
        reasons.add("Unique in-window run count does not reconcile to the API total.")
    grouped = defaultdict(list)
    outcomes = Counter()
    durations = []
    for run in seen.values():
        status, conclusion = run.get("status"), run.get("conclusion")
        if status in PENDING:
            outcomes["pending"] += 1
            continue
        if status != "completed" or conclusion not in ({"success"} | ADVERSE | UNSCORED):
            outcomes["unknown"] += 1
            reasons.add("Unrecognized or incomplete workflow state/conclusion.")
            continue
        if conclusion in UNSCORED:
            outcomes[conclusion] += 1
            continue
        outcome = "success" if conclusion == "success" else "adverse"
        outcomes[outcome] += 1
        duration = runtime_minutes(run)
        if duration is not None:
            durations.append(duration)
        grouped[category(run)].append((outcome, duration))

    details = {}
    for name, _, _ in CATEGORIES:
        records = grouped[name]
        if not records:
            continue
        total = len(records)
        successful = sum(outcome == "success" for outcome, _ in records)
        timings = [duration for _, duration in records if duration is not None]
        average = mean(timings) if timings else None
        success_rate = successful / total * 100
        failure_rate = 100 - success_rate
        failure_penalty = min(failure_rate, 50) if failure_rate > 20 else 0
        duration_penalty = min((average - 10) * 2, 30) if average is not None and average > 10 else 0
        details[name] = {
            "total_runs": total, "successful_runs": successful,
            "success_rate": round(success_rate, 2),
            "avg_duration": round(average, 2) if average is not None else None,
            "duration_observations": len(timings),
            "score": round(max(success_rate - failure_penalty - duration_penalty, 0), 2),
            "failure_penalty": round(failure_penalty, 2),
            "duration_penalty": round(duration_penalty, 2),
        }

    scored = outcomes["success"] + outcomes["adverse"]
    complete = not reasons
    score = None
    if complete and scored:
        weight = sum(weight for name, _, weight in CATEGORIES if name in details)
        score = round(sum(details[name]["score"] * weight_part
                          for name, _, weight_part in CATEGORIES if name in details) / weight, 2)
    status = ("unavailable" if score is None else
              "excellent" if score >= 85 else "good" if score >= 75 else
              "warning" if score >= 50 else "critical")
    if not scored:
        reasons.add("No completed successful/adverse runs are available for scoring.")
    return {
        "timestamp": end.isoformat(),
        "window_start": start.isoformat(),
        "coverage_complete": complete,
        "coverage_notes": sorted(reasons),
        "api_reported_total": declared,
        "total_runs": len(seen),
        "scored_runs": scored,
        "successful_runs": outcomes["success"],
        "failed_runs": outcomes["adverse"],
        "pending_runs": outcomes["pending"],
        "cancelled_runs": outcomes["cancelled"],
        "neutral_runs": outcomes["neutral"],
        "skipped_runs": outcomes["skipped"],
        "unknown_runs": outcomes["unknown"],
        "success_rate": round(outcomes["success"] / scored * 100, 2) if scored else None,
        "overall_health": score, "status": status,
        "status_emoji": {"unavailable": "❓", "excellent": "🟢", "good": "🟡",
                         "warning": "🟠", "critical": "🔴"}[status],
        "category_details": details,
        "average_duration": round(mean(durations), 2) if durations else None,
        "duration_observations": len(durations),
        "alert_needed": complete and status == "critical",
        "trending_direction": "not_assessed",
    }


def performance(data):
    categories = data["category_details"]
    times = {name: {"avg_minutes": row["avg_duration"],
                    "observations": row["duration_observations"]}
             for name, row in categories.items()}
    return {
        "execution_times": times,
        "queue_times": "not assessed",
        "resource_usage": "not assessed",
        "optimization_opportunities": [
            {"category": name, "issue": "long_execution_time",
             "current_time": row["avg_duration"], "target_time": 10,
             "priority": "high" if row["avg_duration"] > 20 else "medium"}
            for name, row in categories.items()
            if row["avg_duration"] is not None and row["avg_duration"] > 10
        ],
    }


def render(data, perf, scope, repository):
    def display(value, suffix=""):
        return "Unavailable" if value is None else f"{value}{suffix}"
    rows = [
        "# Enhanced Workflow Health Dashboard", "",
        f"**Repository:** {repository}",
        f"**Analysis window:** {data['window_start']} to {data['timestamp']}",
        f"**Selected report label:** {scope} (all scopes use the same measured population).",
        f"**Population reconciled:** {'Yes' if data['coverage_complete'] else 'No'}", "",
        "| Metric | Value |", "|---|---|",
        f"| Repository health score | {display(data['overall_health'], '/100')} ({data['status']}) |",
        f"| Unique runs observed / API-reported | {data['total_runs']} / {data['api_reported_total']} |",
        f"| Completed scored runs | {data['scored_runs']} |",
        f"| Scored success rate (observed population) | {display(data['success_rate'], '%')} |",
        f"| Adverse completed runs | {data['failed_runs']} |",
        f"| Pending / cancelled / neutral / skipped / unknown | {data['pending_runs']} / {data['cancelled_runs']} / {data['neutral_runs']} / {data['skipped_runs']} / {data['unknown_runs']} |",
        "| Trend | Not assessed; comparable prior data is unavailable |",
        "", "## Coverage notes",
    ]
    rows.extend(f"- {note}" for note in data["coverage_notes"])
    if not data["coverage_notes"]:
        rows.append("- Unique in-window run inventory reconciles to API total below the documented search ceiling.")
    rows.extend(["", "## Category performance (observed scored runs)", "",
                 "| Category | Score | Success | Scored count | Average runtime | Timings available |",
                 "|---|---:|---:|---:|---:|---:|"])
    for name, row in data["category_details"].items():
        rows.append(f"| {name} | {row['score']}/100 | {row['success_rate']}% | {row['total_runs']} | {display(row['avg_duration'], ' min')} | {row['duration_observations']} |")
    rows.extend(["", "## Performance insights", "",
                 f"- Observed average runtime: {display(data['average_duration'], ' min')} ({data['duration_observations']} measured scored runs).",
                 "- Runtime approximated from run start to last update; missing timing is not zero and does not incur a duration penalty.",
                 "- Queue delay and runner resources are not assessed."])
    for item in perf["optimization_opportunities"]:
        rows.append(f"- {item['category']}: observed average {item['current_time']} min exceeds the 10-minute scoring threshold.")
    rows.extend(["", "## Monitoring alerts", ""])
    if data["alert_needed"]:
        rows.append("- Complete measured population yields a critical score; an alert is eligible when explicitly enabled on the default branch.")
    elif data["overall_health"] is None:
        rows.append("- Insufficient complete, scoreable evidence: no health alert emitted and no healthy status inferred.")
    else:
        rows.append("- The measured score did not meet the critical alert threshold; this does not establish release acceptance.")
    return "\n".join(rows) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", required=True)
    parser.add_argument("--end", required=True)
    parser.add_argument("--scope", choices=("quick", "comprehensive", "detailed", "trending"), required=True)
    parser.add_argument("--repository", required=True)
    args = parser.parse_args()
    source = Path("analysis/raw-data/workflow_runs.json")
    if source.stat().st_size > MAX_RESPONSE_BYTES:
        raise ValueError("Workflow response exceeds analysis size limit")
    data = analyze(json.loads(source.read_text(encoding="utf-8")), timestamp(args.start), timestamp(args.end))
    perf = performance(data)
    for name, contents in (
        ("analysis/metrics/health_analysis.json", json.dumps(data, indent=2) + "\n"),
        ("analysis/metrics/performance_analysis.json", json.dumps(perf, indent=2) + "\n"),
        ("analysis/reports/monitoring-dashboard.md", render(data, perf, args.scope, args.repository)),
    ):
        path = Path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(contents, encoding="utf-8")
    score = "unavailable" if data["overall_health"] is None else f"{data['overall_health']:.2f}"
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write(f"health_score={score}\nhealth_status={data['status']}\n")
        output.write("trending_direction=not_assessed\n")
        output.write(f"coverage_complete={str(data['coverage_complete']).lower()}\n")
        output.write(f"alert_needed={str(data['alert_needed']).lower()}\n")


if __name__ == "__main__":
    main()
