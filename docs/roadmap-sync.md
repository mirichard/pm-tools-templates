# Roadmap synchronization

## Ownership

| Information | Authority | Automation treatment |
| --- | --- | --- |
| Scope, acceptance, residual work, parent relationship | GitHub issue and recorded maintainer decisions | Read state, closure reason and native parent; never infer acceptance from closure |
| Outcome, Horizon, Status, Sprint | Product Roadmap #11 and Now Epic Sprints #12 | Copy actual fields, report missing/conflicting values, never modify them |
| Strategy, priority rationale, release claims | Human-reviewed ROADMAP.md, reviewed strategic placement configuration and decision register | Preserve outside the generated markers; update when decisions change |
| Current status tables and strategic issue matrix | Generated ROADMAP.md blocks and backlog/roadmap-status.md | Propose in one PR; no automatic merge |

The alignment register retains dated decisions, not a second live status database. A closed issue may be completed, not planned or otherwise disposed of; the generated table preserves its closure reason. Acceptance evidence remains in the issue.

## Trigger and review cycle

Issue changes and pushes to protected `main` trigger reconciliation. This covers PR merges into `main` and authorized direct pushes, including report-only changes. Merges into `develop`, `staging`, or another branch trigger the push-based check when their changes reach `main`. Pull requests that touch the synchronizer run read-only validation.

The six-hour schedule picks up user-owned Project field changes. Manual dispatch of **Roadmap synchronization** is a fixed read-only preview; **Roadmap synchronization - Manual publication** is a separate, explicitly selected live operation. Both require the protected repository and its current `main` default branch. The existing automatic events remain live, and `repository_dispatch` with type `roadmap-project-changed` is an optional hook for a separately configured integration. No webhook integration is assumed to exist.

The workflow reads the complete paginated project inventory and all open repository issues, plus issues retained in either Project or the small historical-retention list. Draft items and foreign-repository items are outside this repository's snapshot. Archived open roadmap items are reported as gaps. Authentication errors, missing projects, truncated field pages and unavailable issues fail the run without publishing partial data.

Only the existing status and strategic-roadmap generated blocks of ROADMAP.md and backlog/roadmap-status.md are written on reserved branch `automation/roadmap-status-v3`. One PR is created or refreshed. Identical source data and reviewed placement configuration do not create new content or timestamp churn. Concurrent runs are serialized, branch updates are fast-forward only, and unrecognized branch commits require manual reconciliation. Do not edit the automation branch; change source records or the generator in a separate PR.

Drift flags cover missing Outcome/Horizon/type/status, open issues missing from the roadmap, closed issues with non-Done board status, open issues marked Done, and conflicting board statuses. Flags are review findings, not permission to alter a board or close an issue. Parentless items are shown as Standalone; no parent is guessed. Untracked residual scope is a human closeout check because free-text intent cannot reliably establish that relationship.

At closeout:

1. Record acceptance and merged evidence in the issue; link any residual issue and its native parent.
2. Update the issue and Project status. Keep residual work unscheduled unless explicitly selected.
3. Review the generated synchronization PR and resolve drift in source records.
4. Update curated decision/release narrative if the decision changed, then merge the documentation PR and verify the public view.

## Strategic roadmap and maintenance

The strategic outcome matrix in ROADMAP.md uses the same complete issue and Project snapshot as the issue-level register. Every open repository issue is represented once; counts are records, not delivery effort. Closed records are omitted from the strategic matrix but remain subject to the existing retained-history and native issue/Project reporting policy. Unknown outcomes are visible in an Unmapped / review row rather than omitted. Optional editorial cross-references are not primary placements.

The reviewed `strategicRoadmap` section of [the synchronization configuration](../.github/roadmap-sync.json) is a curated presentation mapping, not a second planning database. Maintainers approve its review date, horizon anchor, concise initiative labels and explicit issue membership in a protected PR. Q1 represents only the verified members of the v2.6.0 plan at its exact open release milestone and matching manifest version; Q2–Q4+ reflect illustrative decision windows, not approved dates or delivery commitments. The generator checks the reviewed outcome, horizon, parent, milestone and sprint facts and active board status before rendering a dated placement. Title changes affecting a dated initiative also trigger placement review; ordinary compatible progress changes do not. The specifically documented #1763 review-status discrepancy is permitted for its approved Q1 placement and remains a separate native drift flag.

New, materially changed, missing-mapping, archived, paused or conflicting items cannot acquire a date automatically. Items whose reviewed placement no longer matches their source data appear once in **Undated / needs placement review**; reviewed research, deferred and operational groups remain undated. If a reviewed source record is absent, the matrix reports that absence without inferring closure or re-creating an open item. A manifest version change withholds the old dated placement policy until a maintainer reviews it. At release turnover, update the human-maintained release view, strategy headings and reviewed mapping; do not slide the old quarterly hypotheses into a new year or promote items based on their Project horizon alone. The synchronization reads the reviewed strategy configuration and version manifest from the same immutable default-branch revision as both generated targets. A change to source-board configuration during collection fails closed.

This view makes no issue, Project, sprint, milestone, priority, estimate or publication changes. Review the generated PR and the linked issue-level evidence; any changed scope or delivery commitment requires a separate owner decision. Strategy review indicators are separate from native status/mapping drift flags; the existing snapshot fingerprint and freshness time still describe the native source-data snapshot, not the editorial placement decision.

## Setup and activation

The workflow uses the job’s read-only `GITHUB_TOKEN` for this public repository and its two public Projects. The test job reads both boards before publication can request the writer token. Every page must report public visibility. A private or inaccessible board stops synchronization. No personal access token is passed to the roadmap jobs. This configuration applies only to the two public boards in `.github/roadmap-sync.json`.

The dedicated private PM Tools Roadmap Sync app is installed only on this repository with Contents and Pull requests read/write. The `roadmap-sync-writer` environment permits only `main` and stores `ROADMAP_APP_PRIVATE_KEY`. Only the automatic reconciliation job and the distinct manual publication workflow exchange this credential for a repository-scoped installation token. The fixed preview job in the original workflow cannot mint or receive the writer token. All three jobs retain the protected environment, and a separate read-only authorization job checks the exact repository and current default branch before entry. The workflow fails closed if the writer credential is missing. No PAT or GITHUB_TOKEN publication fallback exists. Generated PRs may require maintainer approval of checks; no auto-merge is enabled.

A branch ruleset targeting exactly `refs/heads/automation/roadmap-status-v3` restricts creation and updates to the dedicated app identity. Activate it only after an authenticated non-preview run succeeds. Verify a subsequent app publication and denial of writes by ordinary actors. Other branches and workflows are unaffected by this rule. GitHub enforces actor identity, not individual workflow identity: another trusted main workflow deliberately configured to use the same environment could obtain the app credential. Protect workflow changes on main and keep the credential exclusive to the two authorized roadmap workflows; repository owners retain administrative control. Do not enable linear history, because the generator intentionally produces two-parent fast-forward refresh commits.

After merge:

1. Configure the protected app private key and PR-creation setting.
2. Manually dispatch **Roadmap synchronization** (no inputs). Inspect the artifact and drift report; verify Project field names and inventory.
3. Dispatch **Roadmap synchronization - Manual publication** (no inputs). Verify one PR, only the two generated targets changed, both non-overlapping ROADMAP.md generated blocks were maintained, and source decisions were preserved.
4. Run again without changing source data: no new commit should be created. Change a controlled Project field and confirm it is reflected on the next run, then restore it.
5. Observe one scheduled run before claiming the fallback is operational. Record run/PR evidence in the implementation issue.

Existing API/CLI callers must omit the former `preview` input. Run `gh workflow run roadmap-sync.yml --ref main` for preview, or explicitly choose `gh workflow run roadmap-sync-live.yml --ref main` for publication. Former `preview` inputs are no longer declared; callers must migrate without substituting a live operation for a preview.

Missing credentials produce an explicit failure, not a partial issue-only report. Until activation, use the closeout checklist manually. No project-write access or external webhook is required.

## Verification

`node --test tests/roadmap-sync.test.cjs` covers pagination, incomplete reads, closure distinctions, drift, escaping, both generated markers, strategic coverage and safe fallback, release turnover, and publication lifecycle. Pull requests also verify read-only access to the two public boards. They receive no repository secrets or write permissions. Live activation remains a separate acceptance step.

GitHub references: [Projects authentication](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions), [workflow triggers](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [GITHUB_TOKEN behavior](https://docs.github.com/en/actions/concepts/security/github_token).

## Freshness indicators

- **Editorial review date** is maintained by a human reviewing the narrative; synchronization does not change it.
- **Snapshot updated at** is the UTC capture time first recorded for the current source-data fingerprint. It is not a merge/publication time. It changes with source data and is retained for identical data on main or the pending automation branch. Existing snapshots without a timestamp receive one at the next reconciliation; earlier capture times are not guessed.
- **Latest synchronization checks** links to workflow history, where run time, trigger, result and the reconciliation summary establish whether a check found changes. Separate manual publication runs are listed in [their workflow history](https://github.com/mirichard/pm-tools-templates/actions/workflows/roadmap-sync-live.yml). Successful unchanged checks do not create documentation commits. Preview runs do not publish, and a changed snapshot reaches main only after its PR is merged.

The links deliberately show failures and pending runs as well as successes; they are not a claim that the latest check succeeded. Neither freshness indicator establishes acceptance.

## Release and sprint alignment

The generator reads the legacy `Sprint` iteration field and release-specific fields named `v<major>.<minor> Sprint` (currently `v2.5 Sprint`). It preserves all assigned titles and flags multiple calendar assignments instead of silently choosing one. The separate v2.5 calendar preserves the v2.4 planning history where its original dates overlap the newly approved cycle.

Projects manage priority, readiness and sprint execution. The issue milestone records the approved release; parent epics may span releases. Use the same issues in the relevant project views, with Milestone, Sprint, Status and linked PRs visible. Keep research and paused work without a release commitment until explicitly selected.

During sprint planning and closeout, reconcile each selected deliverable's milestone. Moving between sprints does not automatically move an issue between releases. Record release additions, removals and deferrals as repo owner decisions. Use one release-readiness issue for validation, approval, publication and post-release checks; do not duplicate these as separate sprint or testing milestones. For v2.4.0, see [milestone 35](https://github.com/mirichard/pm-tools-templates/milestone/35) and [release-readiness issue #1393](https://github.com/mirichard/pm-tools-templates/issues/1393).

The report includes native issue milestone links and flags:
- Non-archived sprint assignments without a milestone.
- Open issues in closed milestones, including legacy assignments that require review.
- Open issues in the sprint project whose open, numeric repository release milestone differs from `release.json`'s `nextVersion`.

Version mismatches are review prompts: an intentionally later release can be valid. Component-specific tags are excluded from the repository-version comparison. The manifest is read from the same immutable default-branch revision as the generated targets; unavailable or invalid data stops synchronization before output or publication. Milestone values and the manifest version participate in the snapshot fingerprint. These checks never assign milestones, move sprints, change priorities or establish acceptance. Milestone completion counts do not measure release readiness, effort or unselected future scope.

## Reserved-branch recovery — 09/29/2026

Publication from [run 36601868130](https://github.com/mirichard/pm-tools-templates/actions/runs/36601868130) stopped because the old reserved branch head, `2271084f3349bdef221bcae1e76fe0628ce7d2ab`, is a `Merge branch 'main' into automation/roadmap-status` commit rather than a recognized generator commit. The saved preview reports zero drift flags after source reconciliation; the publication failure does not undo those source corrections.

The configured reserved branch is now `automation/roadmap-status-v2`. Preserve `automation/roadmap-status` and PR #1391 as historical evidence. Do not reset, force-push, delete, or merge the old branch. The generator's unrecognized-commit and non-fast-forward protections remain unchanged.

After the repo owner merges this recovery configuration:

1. Inspect the merge-triggered Roadmap synchronization run, or dispatch **Roadmap synchronization - Manual publication** on main if needed. Let the generator create the new reserved branch and replacement PR.
2. Verify only the generated ROADMAP.md sections and backlog/roadmap-status.md changed. Recheck the live drift report; zero drift is not delivery or release acceptance.
3. Once the replacement exists, close #1391 as superseded with reciprocal links and retain its branch/history. Do not close it before a replacement is available.
4. Approve/run the replacement PR's applicable checks and verify the exact final revision. Repo owner retains merge approval.

Never use GitHub's Update branch action or a manual main-merge on the reserved branch. The generator brings in the current main tree through its own publication process. If branch protection requires an update, rerun synchronization; do not bypass its ownership check.


## Reserved-branch recovery — October 30, 2026

During v2.4 preparation, Dependabot Auto-Maintenance selected every bot-authored PR, merged main into reserved branch v2 at `21abdd04b109e033d1e1a6e0f442cdd0280ad3d5`, and enabled auto-merge on #1547. Reconciliation [41077091588](https://github.com/mirichard/pm-tools-templates/actions/runs/41077091588) correctly refused that unrecognized commit.

Maintenance now selects only `dependabot[bot]`. A regression test runs the workflow script with mixed bot/human PRs and verifies that only Dependabot receives updates, rebase comments or auto-merge requests. The generator uses `automation/roadmap-status-v3`; its ownership and fast-forward protections remain intact. Preserve v2 and #1547 as historical evidence, disable its automatic merge, and close #1547 as superseded only after the replacement PR exists. Review and check the replacement before merging. Do not manually edit, merge main into, reset or delete either reserved branch.
