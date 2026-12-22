# Weekly Status Email report and delivery

Both existing UTC schedules remain in effect. The manual action retains
`report_type` (weekly, monthly, sprint, milestone), `methodology` (agile,
traditional, hybrid), and the default preview-only `test_mode=true`.
These are context labels, not evidence of delivery progress. Reports share the
complete, paginated repository issue inventory and seven-day recent-closure
window used by Project Status Report; they exclude pull requests and use a
single reconciled snapshot. Methodology-specific performance measures,
project health, and future targets are not inferred.

Read-only generation checks out the reviewed default branch without persisted
credentials and produces the same report and metrics JSON paths in an isolated
directory. The `weekly-status-email-report` artifact retains the generated data
for 90 days. The `weekly-status-email-email-preview` artifact retains the
rendered HTML for seven days. The HTML contains validated numeric metrics and
a system date, not literal shell placeholders or repository-controlled HTML.

Preview never sends email or commits files. Only a scheduled or explicit
`test_mode=false` run at the repository default branch can pass the separate
delivery authorization and access configured SMTP credentials. Other refs
retain their read-only report and preview artifacts but cannot send mail.
The send job downloads the reviewed artifact from the same workflow run; it
does not check out repository content. An unavailable metric or failed report
generation stops delivery rather than sending placeholder or misleading data.

Delivery requires four explicitly configured repository secrets: `EMAIL_USERNAME`,
`EMAIL_PASSWORD`, `EMAIL_RECIPIENTS` (one or more comma-separated mailboxes,
including display names), and `EMAIL_FROM` (one authorized sender mailbox). No
placeholder sender or recipient is used. Missing configuration skips delivery;
malformed envelope addresses stop the authorized delivery job before SMTP access.
Credential values and addresses are not printed by the validation step.
