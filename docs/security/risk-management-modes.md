# Risk management workflow modes

The issue triggers (opened, edited, labeled) and Tuesday/Friday 10:00 UTC
schedule remain unchanged. The no-argument manual command still assesses
risk. Choose the fixed workflow for the other manual modes:

| Previous action | Manual workflow command |
| --- | --- |
| `assess-risks` | `gh workflow run risk-management.yml` |
| `escalate-high-risks` | `gh workflow run risk-management.yml` |
| `generate-risk-report` | `gh workflow run risk-management-report.yml` |
| `update-risk-register` | `gh workflow run risk-management-register.yml` |

All modes assess risk; a score of at least 20 invokes the critical escalation
job. High scores (15–19) require human action within 24 hours and mitigation
planning within 48 hours. Critical risks retain immediate escalation, project
manager review within two hours, stakeholder notification within four hours,
mitigation planning within 24 hours, and executive briefing above 30. An
existing verified generated open escalation is reconciled, not duplicated.
Unchanged reassessments record a timestamp watermark so older queued
snapshots cannot overwrite newer evidence.
Manual mode is not a dry run. A falling score does not automatically close an
escalation.

The report-only mode does not change the risk-register branch or create a
pull request; its metrics JSON is available as a 14-day workflow artifact. The artifact name includes
the run and attempt identifiers so a full rerun cannot collide with a previous
immutable artifact.
The schedule continues to propose both register and dated metrics files;
the manual register workflow continues to propose only the register update
by pull request. A failed assessment, critical escalation, snapshot download
or snapshot validation blocks downstream publication. Reviewable report
branches retain the existing `risk-report-<run_id>` names and require review
and merge; reviewers must confirm the assessment timestamp remains current.
The workflow will not replace a different existing dated metrics file.

## Assessment and security contract

Assessment and escalation run without a repository checkout or the
status-report PR token. The assessment has read-only issue permission.
Only the critical escalation job receives issue-write permission. Only the
scheduled or explicit register-update job can use repository contents and
pull-request write privileges, including the existing optional
`STATUS_REPORT_PR_TOKEN` for the reviewable report branch. The report-only
job remains permissionless and has no checkout.

The assessment retrieves all pages of the repository issues API, validates
the taxonomy, excludes pull-request and closed rows, and deduplicates issues.
Confirmed automation-generated risk escalation or alert records are excluded
from risk scoring, with ambiguous origin records retained for appropriate
triage. The assessment's same-run data-only artifacts contain the validated
snapshot and metrics projection; consumers verify the producer artifact
identity, digests, repository/run, schema, classification, arithmetic and
metrics projection before use. Neither report consumer queries risks again.
The captured UTC assessment timestamp and next strictly future Tuesday or
Friday at 10:00 UTC are shared by all projections. Scheduled workflows may
be delayed; the next scheduled time is not an execution guarantee.

Each qualifying issue has at most one base severity:

| Label | Points |
| --- | ---: |
| `critical` | 25 |
| `high-risk` | 15 |
| `medium-risk` | 10 |
| `low-risk` | 5 |

Blockers contribute +10 independently once. Conflicting severities use the
highest explicit severity and require triage. A `risk` or `🟡 At Risk`
marker qualifies for triage, but contributes no implicit base severity.
Unclassified or conflicting findings make the label-based subtotal
provisional; a critical known subtotal still escalates. Neither ordinary
bug labels nor ordinary work-priority labels imply a risk severity or add
points. The approved aggregate CRITICAL (≥20), HIGH (≥15) and executive
briefing (>30) thresholds remain unchanged. MEDIUM is the 10–14 reporting
band and LOW is 0–9; zero qualifying findings is explicitly reported
without claiming the project has no risk. A failed or incomplete inventory
does not publish normal results. Schema version 2 distinguishes the
revised scope and scoring from historical assessments without rewriting
earlier reports.

**Deployment prerequisite:** The owner must verify/provision the five
required labels `risk`, `high-risk`, `medium-risk`, `low-risk` and
`escalation` under approved repository administration before enabling or
merging the correction. Existing `critical`, `blocker`, `alert`,
`type:operational`, `high-priority` and `🟡 At Risk` retain their meanings.
The workflows do not create labels, relabel ordinary tickets, or widen
permissions. Missing required labels produce an explicit failed assessment
instead of a false zero score. Do not invoke the critical-capable live
workflow solely for testing.

The regression suite uses mock GitHub CLI calls, actual inline assessment,
escalation and reporting scripts, and workflow permission and trigger
checks. It does not publish issues, branches, pull requests or artifacts
in the real repository. This maintenance correction does not change
existing sprint or release commitments.
