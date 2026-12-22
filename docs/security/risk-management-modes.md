# Risk management workflow modes

The existing issue triggers (opened, edited, labeled) and Tuesday/Friday
10 AM UTC schedule remain unchanged. The existing no-argument manual
command still assesses risk. Choose the fixed workflow for the other
manual modes:

| Previous action | Manual workflow command |
| --- | --- |
| `assess-risks` | `gh workflow run risk-management.yml` |
| `escalate-high-risks` | `gh workflow run risk-management.yml` |
| `generate-risk-report` | `gh workflow run risk-management-report.yml` |
| `update-risk-register` | `gh workflow run risk-management-register.yml` |

The original escalation-only selection did not change the outcome: any
critical issue contributes 25 points and the critical threshold is 20.
All modes continue to create the existing escalation issue when the
assessment is critical. The report-only mode does not change the
risk-register branch or create a risk-register pull request; its metrics
JSON is now available as a 14-day workflow artifact (previously it was a
runner-local file and disappeared at completion). The schedule continues to
generate both register and metrics files; the manual register workflow
continues to propose the register update by pull request.

Assessment and escalation run without a repository checkout or the
status-report PR token. The assessment has read-only issue permission.
Only the critical escalation job receives issue-write permission. Only
the scheduled or explicit register-update job can use repository contents
and pull-request write privileges, including the existing optional
`STATUS_REPORT_PR_TOKEN` for the reviewable report branch. An unsuccessful
assessment or escalation prevents a downstream register proposal.

The risk scoring thresholds, label filters, issue query limits, and
reviewable branch naming remain the same. The change does not establish
that every issue is discovered or that every risk has been assessed.
A manual workflow can still cause the pre-existing critical escalation
issue side effect; it is not a dry-run.

The regression suite uses mock GitHub CLI calls, actual scoring/report
shell, and workflow permission and trigger checks. It does not publish
issues, branches, pull requests or artifacts in the real repository.
