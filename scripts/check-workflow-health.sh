#!/usr/bin/env bash
# Read-only checks: propagate validation, tool, and network failures to CI.
set -euo pipefail
mkdir -p health-reports
case "${1:-}" in
  lint)
    shopt -s nullglob
    workflows=(.github/workflows/*.yml .github/workflows/*.yaml)
    if (( ${#workflows[@]} == 0 )); then
      echo "No executable workflow files found." >&2
      exit 1
    fi
    # GitHub executes top-level workflows, not archived subdirectories.
    #
    # GitHub Actions supports concurrency.queue: max, but the verified,
    # pinned actionlint release 1.7.7 predates that property. Independently
    # enforce the exact approved escalation policy; then lint every other
    # byte/field with actionlint (no ignored diagnostics or excluded files).
    # Keep the lint-only copy below the workflow directory so actionlint
    # retains project context, and enumerate workflows before creating it.
    if [[ -f .github/workflows/risk-management-assessment.yml || -L .github/workflows/risk-management-assessment.yml ]]; then
      lint_tmp=$(mktemp -d .github/workflows/.risk-actionlint.XXXXXXXX)
      trap 'rm -f -- "$lint_tmp/risk-management-assessment.yml"; rmdir -- "$lint_tmp"' EXIT
      if ! python3 - .github/workflows/risk-management-assessment.yml "$lint_tmp/risk-management-assessment.yml" <<'PYTHON' 2>&1 | tee health-reports/actionlint.txt
import re
import sys
from pathlib import Path

source, target = (Path(arg) for arg in sys.argv[1:])
def require(condition, message):
    if not condition:
        raise ValueError(message)

try:
    require(source.is_file() and not source.is_symlink(), "unsafe risk workflow source")
    original = source.read_bytes()
    original.decode("utf-8")
    lines = original.splitlines(keepends=True)
    bodies = [line.rstrip(b"\r\n") for line in lines]

    # Require the canonical block spelling/indentation. The final pinned
    # actionlint pass validates the rest of YAML and workflow semantics.
    # No parser or regex suppression is applied to any other field.
    def significant(line):
        return bool(line.strip()) and not line.lstrip().startswith(b"#")

    def block_end(start, indentation):
        for index in range(start + 1, len(bodies)):
            if significant(bodies[index]) and re.match(
                    rb"^ {0," + str(indentation).encode() + rb"}\S", bodies[index]):
                return index
        return len(bodies)

    def exactly_one(value, start, end):
        indices = [index for index in range(start, end) if bodies[index] == value]
        require(len(indices) == 1, "missing or duplicate canonical " + value.strip().decode())
        return indices[0]

    jobs = exactly_one(b"jobs:", 0, len(bodies))
    end_jobs = block_end(jobs, 0)
    escalation = exactly_one(b"  escalation:", jobs + 1, end_jobs)
    end_escalation = block_end(escalation, 2)
    concurrency = exactly_one(b"    concurrency:", escalation + 1, end_escalation)
    end_concurrency = block_end(concurrency, 4)
    members = [index for index in range(concurrency + 1, end_concurrency)
               if significant(bodies[index])]
    require([bodies[index] for index in members] == [
        b"      group: pmtt-risk-critical-escalation-v1",
        b"      queue: max",
    ], "risk escalation must use exactly group pmtt-risk-critical-escalation-v1 "
       "and queue: max; cancel-in-progress is not permitted")

    queue_index = members[1]
    newline = lines[queue_index][len(bodies[queue_index]):]
    lines[queue_index] = b"      # queue: max (independently validated above)" + newline
    # Replace only the approved property, preserve every remaining byte
    # and line number. Never edit the actual workflow.
    target.write_bytes(b"".join(lines))
    print("Validated exact risk escalation concurrency queue policy for actionlint compatibility.")
except (OSError, UnicodeError, ValueError) as error:
    print("Risk escalation concurrency compatibility validation failed: " + str(error),
          file=sys.stderr)
    sys.exit(1)
PYTHON
      then
        exit 1
      fi
      for index in "${!workflows[@]}"; do
        if [[ "${workflows[$index]}" == .github/workflows/risk-management-assessment.yml ]]; then
          workflows[$index]="$lint_tmp/risk-management-assessment.yml"
        fi
      done
      actionlint -shellcheck= -pyflakes= "${workflows[@]}" 2>&1 | tee -a health-reports/actionlint.txt
    else
      actionlint -shellcheck= -pyflakes= "${workflows[@]}" 2>&1 | tee health-reports/actionlint.txt
    fi
    echo "Actions syntax passed for ${#workflows[@]} top-level workflow files."
    ;;
  audit)
    target_dir="${2:-.}"
    if [[ ! -f "$target_dir/package.json" || ! -f "$target_dir/package-lock.json" ]]; then
      echo "$target_dir/package.json and package-lock.json are required." >&2
      exit 1
    fi
    report_name=$(echo "$target_dir" | tr '/.' '--' | sed 's/^-*//')
    report_path="health-reports/npm-audit${report_name:+-$report_name}.json"
    echo "Auditing runtime dependencies in $target_dir; failing at moderate severity or above."
    # Only pass --prefix when a directory argument was actually given, so the
    # no-argument (root) call keeps its exact original argv for callers/tests
    # that depend on it.
    prefix_args=()
    if [[ -n "${2:-}" ]]; then
      prefix_args=(--prefix "$target_dir")
    fi
    npm_exit=0
    npm audit "${prefix_args[@]}" --package-lock-only --ignore-scripts --omit=dev --audit-level=moderate --json > "$report_path" || npm_exit=$?

    # Validate the supported npm report schema and moderate-severity exit policy.
    shape=$(python3 - "$report_path" "$npm_exit" <<'PYTHON'
import json, sys
def require(condition, message):
    if not condition:
        raise ValueError(message)
try:
    with open(sys.argv[1]) as f:
        data = json.load(f)
    require(isinstance(data, dict), 'report must be an object')
    require('error' not in data and 'errors' not in data, 'operational error in report')
    require(type(data.get('auditReportVersion')) is int and data['auditReportVersion'] == 2, 'unsupported report version')
    findings = data.get('vulnerabilities')
    require(isinstance(findings, dict), 'vulnerabilities must be an object')
    levels = ('info', 'low', 'moderate', 'high', 'critical')
    counts = dict.fromkeys(levels, 0)
    for name, finding in findings.items():
        require(isinstance(finding, dict) and finding.get('severity') in levels, 'invalid finding severity')
        counts[finding['severity']] += 1
    metadata = data.get('metadata')
    require(isinstance(metadata, dict), 'metadata must be an object')
    totals = metadata.get('vulnerabilities')
    require(isinstance(totals, dict), 'missing vulnerability counts')
    for level in (*levels, 'total'):
        count = totals.get(level)
        require(type(count) is int and count >= 0, 'invalid vulnerability count')
        expected = len(findings) if level == 'total' else counts[level]
        require(count == expected, 'inconsistent vulnerability counts')
    actionable = any(counts[level] for level in ('moderate', 'high', 'critical'))
    require(int(sys.argv[2]) == (1 if actionable else 0), 'exit status inconsistent with moderate severity policy')
except (ValueError, OSError, TypeError) as error:
    print('malformed/operational_error: ' + str(error))
else:
    print('report')
PYTHON
    )

    if [[ "$shape" == "report" ]]; then
      if [[ "$npm_exit" -eq 0 ]]; then
        echo "Runtime dependency audit for $target_dir passed at the moderate threshold."
      else
        cat "$report_path"
        echo "Dependency audit for $target_dir found vulnerabilities at or above the moderate threshold (exit $npm_exit); inspect $report_path." >&2
        exit "$npm_exit"
      fi
    else
      cat "$report_path" >&2
      echo "Dependency audit for $target_dir could not produce a valid report ($shape) - this is a tool/registry/parse error, not a vulnerability finding; inspect $report_path." >&2
      # Reserved for operational failures; the runner records this separately.
      exit 2
    fi
    ;;
  *)
    echo "Usage: $0 {lint|audit}" >&2
    exit 2
    ;;
esac

