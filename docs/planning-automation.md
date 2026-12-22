# Backlog, sprint and acceptance preparation

Three scheduled entry points and a dedicated on-demand publication workflow use one deterministic engine, `scripts/planning-automation.cjs`:

| Workflow | Schedule (UTC) | Result |
|---|---|---|
| Acceptance and Status Reconciliation | Weekdays 13:23 | Flags issue/board disagreement and missing issue-specific acceptance records |
| Weekly Backlog Triage Automation | Tuesday 14:00 | Reviews new, untriaged and aging active work using full pagination |
| Sprint Planning Preparation | Monday 09:00 | Checks actual iteration dates, leaf work, dependencies, owner decisions, estimates and capacity |

Manual dispatch of Sprint Planning Preparation and Weekly Backlog Triage Automation is preview-only (read-only repository credentials, no inputs). **Publish Planning Decision Digest** is the explicit on-demand publication workflow for their shared digest and requires the default branch. Acceptance and Status Reconciliation retains its existing preview and optional issue-number controls. Each run retains the snapshot and Markdown report for 14 days and writes its Actions summary. Scheduled runs update one marked `planning-digest` operational issue, never a new weekly duplicate. A closed digest is not reopened. Missing backlog/delivery access or incomplete collection fails before publication. If Project 13 cannot be resolved, the digest explicitly reports research-stage checks as unavailable while continuing acceptance/backlog/sprint checks. Project reads use a separate client created with `getOctokit(process.env.PROJECT_TOKEN)` and the existing read-only `ROADMAP_PROJECT_TOKEN`; the job's repository client publishes the digest and its label. Setting an authorization header on that repository client's GraphQL defaults does not switch its authentication, because Octokit's authentication hook replaces the header. The project credential requires `read:project` and an account with access to the private discovery project. The standalone diagnostic run and a planning preview establish actual coverage; no project-write scope is required.

## Owner decisions

`.github/planning-policy.json` holds approved calendar/selection references, planning estimates, capacity and review records. Empty readiness/acceptance maps mean unrecorded, not rejected. Existing user approvals are preserved in their source records; adding structured references is a transcription task, not a demand to repeat validation. Do not infer acceptance from arbitrary green CI, commit keywords, issue closure or checklist completion.

A readiness record keyed by issue number contains `owner`, `date` (YYYY-MM-DD), `record` (repository issue/PR decision URL), `decision: ready`, plus explicit `outcome`, `scope`, `acceptance`, and `dependencies` text. Acceptance adds `decision: accepted`, exact 40-character `revision`, and `criteria` entries containing `criterion`, `evidence` URL and `result: pass`. These records require review against the linked evidence; structural validation is not independent proof that the evidence passed. Owner-approved deferrals must be explicit in scope and linked residual issues.

Capacity is null until confirmed. Estimate sums are scenario ranges, not velocity forecasts. The parallel discovery allowance is reserved before any capacity-based sprint commitment. See [the discovery plan](../research/v2.5-discovery-plan.md).

## Project workflow settings

Acceptance must remain deliberate: disable automatic Done-to-issue-close and issue-closed-to-Done rules. Reopened work returns to Todo for review. Merged PR items should enter review rather than imply accepted parent scope. Keep normal item intake, subissue addition and PR-link progress support. The report does not rewrite historical project statuses, close issues, assign priorities, carry work into another sprint or publish releases.

## Validation and operation

Run `node --test tests/planning-automation.test.cjs tests/weekly-triage.test.cjs tests/roadmap-sync.test.cjs`. PR checks run the same rules without project secrets. After merging, dispatch Sprint Planning Preparation or Weekly Backlog Triage Automation without inputs, inspect the artifact for actual access/schema/data issues, and only if publication is intended, dispatch Publish Planning Decision Digest on the default branch. For scripts that previously dispatched sprint-management.yml or weekly-triage-automation.yml with preview=true, omit the input; migrate preview=false to planning-publish-digest.yml without inputs. Legacy preview=false must not authorize either older entry point to publish. For Acceptance and Status Reconciliation only, continue using its existing preview=true/false and optional issue_number controls. Rerun publication to verify the same digest is reused. Review warnings as decisions rather than treating a green workflow as release readiness.

The workflows check out the default branch for scheduled/manual execution; unreviewed branch content never receives the project token. No Jira writes, release publication, notifications to participants, analytics activation or AI restoration occur.
