# Status report preview and publication

Project Status Report retains the existing weekly schedule, Monday schedule,
manual report-type and methodology choices, and test-mode preview by default.
Read-only generation checks out reviewed default-branch source without the
collaborator publication credential. It creates the Markdown report and metrics
JSON in an isolated directory and retains both in the
`status-reporting-report-preview` artifact. Preview also generates the email
artifact and links it to the run; neither a repository commit nor email is sent.

Explicit publication (`test_mode=false`) and scheduled publication require the
repository default branch. Only after that authorization succeeds does the
publication job receive the configured `STATUS_REPORT_PR_TOKEN` (or repository
token). It uses the exact reviewed source revision from generation and the
same-run artifact, stages the two validated report paths, and opens or reuses a
review PR. An existing divergent per-run branch is not overwritten. If a rerun
encounters a rejected non-fast-forward push, review the existing branch/PR and
start a new authorized run instead of forcing an update. The email-send step
requires successful authorized publication and configured mail credentials. No
branch-protection rules are modified.

Issue and milestone text in the email is HTML-escaped before rendering. Label
CSS classes come from a fixed mapping, numerical progress/counts are validated,
and malformed source data fails the email-generation step rather than producing
unsafe markup or a misleading empty-report fallback.

Delivery requires four explicitly configured repository secrets: `EMAIL_USERNAME`,
`EMAIL_PASSWORD`, `EMAIL_RECIPIENTS` (one or more comma-separated mailboxes,
including display names), and `EMAIL_FROM` (one authorized sender mailbox). No
placeholder sender or recipient is used. Missing configuration skips delivery;
malformed envelope addresses stop the authorized delivery job before SMTP access.
Credential values and addresses are not printed by the validation step.
