# Project health dashboard automation

Scheduled runs (every six hours), issue events and pull request open/close events
continue generating the comprehensive project-health report. All runs upload the
Markdown, when implemented for that mode, and machine-readable metrics JSON as
the `dashboard-report-<run-id>` artifact for 14 days. Pull request runs are
read-only and never update develop.

The four manual actions have fixed report modes and accept no inputs:

| Action | Previous `dashboard_type` | Output |
| --- | --- | --- |
| Project Health Dashboard Generator | comprehensive | Project-health Markdown and metrics JSON |
| Executive Project Dashboard Generator | executive | Executive Markdown and metrics JSON |
| Technical Dashboard Metrics (artifact only) | technical | Metrics JSON; no distinct Markdown was implemented |
| Stakeholder Dashboard Metrics (artifact only) | stakeholder | Metrics JSON; no distinct Markdown was implemented |

Migrate old `dashboard-generation.yml` dispatches by dropping
`dashboard_type=comprehensive` or selecting the corresponding new named action
(`dashboard-generation-executive.yml`, `dashboard-generation-technical.yml`,
`dashboard-generation-stakeholder.yml`) without inputs. Do not retry old
non-comprehensive inputs against the comprehensive action: legacy inputs cannot
authorize publication.

Scheduled, issue-triggered, and explicit comprehensive/executive manual runs on
the default branch can publish their generated Markdown report to develop.
Manual runs from other refs generate an artifact but cannot publish. Each
publication starts at the fetched develop branch tip, stages only the fixed
report path, verifies the resulting commit's parent and changed file and uses
a non-forced push. It does not transfer commits from the triggering branch,
change branch rules, rebase, or force push. If develop has moved or branch
protection rejects the push, the publication fails; the report remains in the
run artifact. JSON remains artifact-only, avoiding a new daily tracked output.
Technical and stakeholder modes never request a write token.

These reports use the existing GitHub issue metrics methodology and are not
acceptance or release-readiness evidence. No project-field changes, issue
updates, or external notifications are performed by this dashboard workflow.
