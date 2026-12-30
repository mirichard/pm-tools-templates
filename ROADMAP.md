# Roadmap

**Editorial review date:** 12/26/2026 (release history, delivery plan and backlog decisions)

**v2.5.1 shipped December 26, 2026.** This patch consolidates security, usability and reliability corrections without expanding the accepted feature scope of v2.5.0 (published December 21). The [version manifest](release.json) identifies the next planned feature release as **v2.6.0 — Analytics Project Starter Kit**, targeted for **March 28, 2027**, subject to qualification and owner approval.

[Release roadmap](#release-roadmap) · [Strategic outlook](#strategic-product-roadmap--2027) · [Upcoming release](#approved-v260-direction--december-21-2026) · [Released](#released) · [Sprint status](#current-delivery-snapshot) · [Outcomes](#current-outcome-map) · [Follow-up](#outstanding-follow-up) · [Unscheduled candidates](#unscheduled-candidates) · [History](#historical-planning-decisions)

[Use the library](README.md) · [Release history](https://github.com/mirichard/pm-tools-templates/releases) · [Open work](https://github.com/mirichard/pm-tools-templates/issues?q=is%3Aissue%20is%3Aopen) · [Milestones](https://github.com/mirichard/pm-tools-templates/milestones)

<!-- supported-release -->
Published and supported for the accepted scope: [v2.5.1 — Security, usability and reliability maintenance](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1) at `cfaf7e5289a905d0b81e30071ac18382cd06aa50`. Scope: unified search, guided Project Charter and local transcript requirements (unchanged feature scope); security, usability and reliability maintenance. [Acceptance](https://github.com/mirichard/pm-tools-templates/issues/1564) · [Security remediation record](https://github.com/mirichard/pm-tools-templates/issues/1861). The website identifies its own build separately. Next draft target: v2.6.0.
<!-- /supported-release -->

## Release roadmap

**Curated release sequence — reviewed December 26, 2026.** The near-term view distinguishes published releases from planned delivery increments and the readiness-dependent publication target. See the [approved v2.6.0 direction](#approved-v260-direction--december-21-2026) for scope and capacity, and [Released](#released) for published release history.

![Release sequence: v2.5.0 and v2.5.1 published in December 2026; Sprints 7–9 in January–March 2027; v2.6.0 conditional target March 28, 2027.](docs/assets/roadmap-release-timeline.png)

Maintainers: retain the [editable diagram source](docs/assets/roadmap-release-timeline.mmd) and regenerate the image whenever the curated sequence changes.

*Sequence shown, not calendar scale. December release dates are actual (2026); Sprint 7–9 and the conditional v2.6.0 target are in 2027. The detailed approved plan below is the text alternative for dates, scope and capacity.*

Feature delivery typically uses three three-week sprints, with additional planning and contingency outside sprint delivery; approximately twelve weeks is an illustrative cadence rather than a release commitment. Patch releases occur as needed. The v2.6.0 plan below is the only approved future release schedule. Maintainers must reconcile this curated sequence and the release narrative with the [version manifest](release.json), published release records and approved milestones whenever the current or next release version, target date or sprint plan changes; synchronization updates issue evidence, not the curated release sequence.

## Strategic product roadmap — 2027

The strategic outlook communicates the proposed sequence of outcomes and confidence. Q1 reflects the approved v2.6.0 plan; Q2 onward represents indicative planning hypotheses, not approved delivery dates, scope, sprint assignments, estimates or priority changes. The time horizons are not promises of quarterly releases.

Each issue retains its authoritative Project horizon, priority, status, parent and sprint assignment. Parent epics are rollups, not additional delivery effort; counts refer to open issue records. A candidate's quarter reflects a possible decision or refinement window, not selection for implementation or publication. Continuous security and repository maintenance remains visible separately from feature commitments.

| Q1 · March | Q2 · June | Q3 · September | Q4+ · December or beyond |
| --- | --- | --- | --- |
| **Approved plan** | **Next candidates** | **Proposed refinement** | **Later options** |
| Analytics Project Starter Kit | Find, customize and apply templates; validate existing integration guidance | Practical PM guidance; traceable value decisions; mapping foundation | Evaluate bounded automation use cases |
| Conditional target: Mar 28 | Selection and estimates required | Not selected for delivery | Not selected for delivery |

### Outcome and initiative map

<!-- strategic-roadmap:start -->
**70 open issue records represented once.** 10 require placement review in the undated column. Reviewed placement policy: 2026-12-26. Counts are records, not delivery effort.

| Outcome (open records) | Q1 · Approved | Q2 · Next candidates | Q3 · Proposed refinement | Q4+ · Later options | Undated / paused / ongoing |
| --- | --- | --- | --- | --- | --- |
| Find and customize templates · 3 | — | Discovery &amp; selection [#323](https://github.com/mirichard/pm-tools-templates/issues/323); Guided onboarding [#284](https://github.com/mirichard/pm-tools-templates/issues/284); Navigation (Later: refinement only) [#69](https://github.com/mirichard/pm-tools-templates/issues/69) | — | — | — |
| Practical PM guidance · 14 | Analytics starter kit (parent rollups) [#1755](https://github.com/mirichard/pm-tools-templates/issues/1755), [#1756](https://github.com/mirichard/pm-tools-templates/issues/1756), [#1757](https://github.com/mirichard/pm-tools-templates/issues/1757); Requirements/data design, quality assessment, editable plan, readiness evidence and worked journey [#1758](https://github.com/mirichard/pm-tools-templates/issues/1758), [#1759](https://github.com/mirichard/pm-tools-templates/issues/1759), [#1760](https://github.com/mirichard/pm-tools-templates/issues/1760), [#1761](https://github.com/mirichard/pm-tools-templates/issues/1761), [#1762](https://github.com/mirichard/pm-tools-templates/issues/1762), [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763) | — | Program Management, Product Owner and Release Manager guidance [#47](https://github.com/mirichard/pm-tools-templates/issues/47), [#49](https://github.com/mirichard/pm-tools-templates/issues/49), [#50](https://github.com/mirichard/pm-tools-templates/issues/50); Industry adaptation guidance [#64](https://github.com/mirichard/pm-tools-templates/issues/64) | — | Schedule-governance research [#1819](https://github.com/mirichard/pm-tools-templates/issues/1819) |
| Supported integrations · 4 | — | Integration epic [#318](https://github.com/mirichard/pm-tools-templates/issues/318); Power Automate and Zapier guide validation [#59](https://github.com/mirichard/pm-tools-templates/issues/59), [#60](https://github.com/mirichard/pm-tools-templates/issues/60); Excel starter (reserve / validation only) [#62](https://github.com/mirichard/pm-tools-templates/issues/62) | — | — | — |
| Community participation · 9 | — | — | — | — | Deferred participation, opt-in usage analytics and restricted intake [#77](https://github.com/mirichard/pm-tools-templates/issues/77), [#1480](https://github.com/mirichard/pm-tools-templates/issues/1480), [#1481](https://github.com/mirichard/pm-tools-templates/issues/1481), [#1546](https://github.com/mirichard/pm-tools-templates/issues/1546); Ongoing reports and triage [#1313](https://github.com/mirichard/pm-tools-templates/issues/1313), [#1314](https://github.com/mirichard/pm-tools-templates/issues/1314), [#1629](https://github.com/mirichard/pm-tools-templates/issues/1629); Discovery and writer-key maintenance [#1566](https://github.com/mirichard/pm-tools-templates/issues/1566), [#1767](https://github.com/mirichard/pm-tools-templates/issues/1767) |
| Value &amp; benefits · 4 | — | — | Executive guidance, benefits and ROI [#320](https://github.com/mirichard/pm-tools-templates/issues/320), [#341](https://github.com/mirichard/pm-tools-templates/issues/341) | — | Risk scoring and delivery bottlenecks (research only) [#1740](https://github.com/mirichard/pm-tools-templates/issues/1740); Needs placement review: [#1161](https://github.com/mirichard/pm-tools-templates/issues/1161) &#91;Research candidate&#93;&#91;Risk&#93; Risk register with deterministic scoring engine |
| Bounded workflow automation · 18 | — | — | Mapping foundation and parent rollup; refinement before dependent use cases [#365](https://github.com/mirichard/pm-tools-templates/issues/365), [#367](https://github.com/mirichard/pm-tools-templates/issues/367) | Status collection/reporting, views, communications, reminders and bots [#368](https://github.com/mirichard/pm-tools-templates/issues/368), [#369](https://github.com/mirichard/pm-tools-templates/issues/369), [#370](https://github.com/mirichard/pm-tools-templates/issues/370), [#371](https://github.com/mirichard/pm-tools-templates/issues/371), [#376](https://github.com/mirichard/pm-tools-templates/issues/376), [#377](https://github.com/mirichard/pm-tools-templates/issues/377); UAT, deliverables and checklists [#372](https://github.com/mirichard/pm-tools-templates/issues/372), [#380](https://github.com/mirichard/pm-tools-templates/issues/380), [#381](https://github.com/mirichard/pm-tools-templates/issues/381); Integration and calendars [#374](https://github.com/mirichard/pm-tools-templates/issues/374), [#378](https://github.com/mirichard/pm-tools-templates/issues/378); Analytics, resources and budget [#375](https://github.com/mirichard/pm-tools-templates/issues/375), [#382](https://github.com/mirichard/pm-tools-templates/issues/382), [#383](https://github.com/mirichard/pm-tools-templates/issues/383) | Release workflow and RAID auto-starter (discovery; depends on mapping) [#373](https://github.com/mirichard/pm-tools-templates/issues/373), [#379](https://github.com/mirichard/pm-tools-templates/issues/379) |
| Trustworthy AI insights · 13 | — | — | — | — | Deferred stakeholder sentiment and stance [#1162](https://github.com/mirichard/pm-tools-templates/issues/1162); Broader AI insights, sentiment and forecasting (retained/deferred) [#92](https://github.com/mirichard/pm-tools-templates/issues/92), [#105](https://github.com/mirichard/pm-tools-templates/issues/105), [#523](https://github.com/mirichard/pm-tools-templates/issues/523); Estimate-review research [#1702](https://github.com/mirichard/pm-tools-templates/issues/1702); Needs placement review: [#1293](https://github.com/mirichard/pm-tools-templates/issues/1293) Bug: AI insights lacks effective lint configuration; [#1298](https://github.com/mirichard/pm-tools-templates/issues/1298) Bug: AI insights build configuration and remaining test failures; [#1329](https://github.com/mirichard/pm-tools-templates/issues/1329) EPIC: Restore AI insights after reliability validation; [#1372](https://github.com/mirichard/pm-tools-templates/issues/1372) Task: AI recovery SIT for model, API and dashboard contracts; [#1373](https://github.com/mirichard/pm-tools-templates/issues/1373) Task: Define AI recovery UAT scenarios and acceptance ownership; [#1374](https://github.com/mirichard/pm-tools-templates/issues/1374) Task: Evaluate AI recovery risk model against agreed accuracy and calibration gates; [#1375](https://github.com/mirichard/pm-tools-templates/issues/1375) Task: Execute AI recovery UAT and record user acceptance evidence; [#1376](https://github.com/mirichard/pm-tools-templates/issues/1376) Task: Reconcile AI recovery restoration gates and release acceptance |
| Repository reliability · 5 | Continuous maintenance | Continuous maintenance | Continuous maintenance | Continuous maintenance | Unscheduled acceptance verification, CI tuning, preflight, inventory and toolchain [#1909](https://github.com/mirichard/pm-tools-templates/issues/1909), [#1910](https://github.com/mirichard/pm-tools-templates/issues/1910), [#1911](https://github.com/mirichard/pm-tools-templates/issues/1911), [#1912](https://github.com/mirichard/pm-tools-templates/issues/1912); Needs placement review: [#1406](https://github.com/mirichard/pm-tools-templates/issues/1406) Task: Resolve TypeScript 7 toolchain compatibility blockers |

**Q2 candidate records:** 6 with Project horizon Next and 1 Later refinement candidate(s), not selected delivery scope. [Complete issue-level status and drift report](backlog/roadmap-status.md).

<!-- strategic-roadmap:end -->

**Q2 scope decision:** Test comparative value, estimates, dependencies and capacity before selecting a bounded set of Next candidates. Navigation [#69](https://github.com/mirichard/pm-tools-templates/issues/69) is a Later refinement candidate linked to discovery. Optional pull-forward of program-level coordination [#47](https://github.com/mirichard/pm-tools-templates/issues/47) or schedule-governance research [#1819](https://github.com/mirichard/pm-tools-templates/issues/1819) requires owner approval after estimation and capacity review; these references are not additional open records or Q2 assignments. Q2 capacity has not been approved; v2.6.0's 144h planned / 36h reserve model is a provisional comparison point only.

**Continuous:** Reserve or select security, reliability and maintenance capacity explicitly; an open research or maintenance item is not necessarily scheduled.

### How to read the strategic outlook

- **Approved:** scope selected; publication remains subject to qualification and owner approval.
- **Next:** higher-priority candidate queue; fit, value, dependencies and capacity must be tested before selection.
- **Later:** suggested sequencing for refinement; no feature or date commitment.
- **Undated:** research, deferred, paused or ongoing operational work remains visible without an approved release date.

Use the [synchronized issue-level status and drift report](backlog/roadmap-status.md) for authoritative captured issue and Project values and the [Product Vision and evidence guidance](backlog/product-goal.md) for candidate selection. Quarterly hypotheses are not written back to GitHub Projects or milestones. Maintainers review the outlook when approved release scope, priorities or material dependencies change; new quarterly commitments require a separate owner decision.

## Approved v2.6.0 direction — December 21, 2026

**Product goal** — Give project managers an editable Analytics Project Starter Kit to plan delivery, assess data quality and document readiness with evidence.

**Target: March 28, 2027**, following v2.5.1 and subject to release qualification and owner publication authorization. [Release epic #1755](https://github.com/mirichard/pm-tools-templates/issues/1755) · [Release milestone](https://github.com/mirichard/pm-tools-templates/milestone/39) · [Product Roadmap](https://github.com/users/mirichard/projects/11) · [Now Epic Sprints](https://github.com/users/mirichard/projects/12).

- **Planning and documentation** ([#1757](https://github.com/mirichard/pm-tools-templates/issues/1757)) includes requirements and data design templates, an editable project plan, tailoring guidance, a worked example and kit navigation.
- **Data quality** ([#1756](https://github.com/mirichard/pm-tools-templates/issues/1756)) covers assessment, remediation and an evidence-linked readiness report.

**December 25 owner decision** — [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763) is accepted with conditions: deterministic, vendor-neutral assessment and evidence-linked reporting using approved existing tools, with optional human-reviewed AI guidance only. Separate computational reproduction supports the direction; independent human reference validation and downstream acceptance remain pending. The four-hour Sprint 7 allocation remains for scheduled evidence and decision reconciliation; no new AI engine, software dependency, AI benefit claim, or early implementation/publication authorization.

| Sprint | Dates (2027) | Planned work | Effort | Capacity / reserve |
| --- | --- | --- | ---: | ---: |
| [Sprint 7](https://github.com/users/mirichard/projects/12/views/11) | Jan 25–Feb 14 | [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763) evidence and decision reconciliation (4h); [#1759](https://github.com/mirichard/pm-tools-templates/issues/1759) requirements and data design (22h); [#1762](https://github.com/mirichard/pm-tools-templates/issues/1762) quality assessment/remediation (22h) | 48h | 60h / 12h |
| [Sprint 8](https://github.com/users/mirichard/projects/12/views/12) | Feb 15–Mar 7 | [#1758](https://github.com/mirichard/pm-tools-templates/issues/1758) editable plan and tailoring (24h); [#1761](https://github.com/mirichard/pm-tools-templates/issues/1761) evidence-linked quality readiness report (24h) | 48h | 60h / 12h |
| [Sprint 9](https://github.com/users/mirichard/projects/12/views/13) | Mar 8–28 | [#1760](https://github.com/mirichard/pm-tools-templates/issues/1760) worked journey, navigation and release qualification (48h, including 12h qualification) | 48h | 60h / 12h |
| Total | Nine weeks | Six execution items | 144h | 180h / 36h |

**Capacity approved December 21** — Each three-week sprint budgets 20 delivery-equivalent hours per week, with 80% planned and 20% in reserve. Owner review adds 2h per sprint (6h total) outside that budget. The three parent epics add no hours. Estimates range from 36h to 64h per sprint. The high end exceeds capacity by 4h. Confirm availability at each sprint start and reassess weekly.

## Released

| Delivery | What it provides | Record |
| --- | --- | --- |
| v2.5.1 — Security, usability and reliability maintenance | Security and dependency fixes, CLI provider approval and credential boundaries, usability improvements and automation/synchronization corrections | [Published release — 12/26/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1) |
| v2.5.0 — Find and apply a template | Unified search across 188 documentation sources, guided Project Charter drafting and download, and local extraction, review and export of requirements from transcripts | [Published release — 12/21/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.0) |
| v2.4.0 — Template workflows, community intake and delivery reliability | Browser customization, Design Thinking/Lean Startup kits, sanitized-file/text contribution and feedback, and delivery/security maintenance | [Published release — 10/30/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.4.0) |
| v2.3.0 (vNext) — Value Delivery System Upgrade | Benefits and value-delivery guidance; six performance domains; context-sensitive template selection; principles and applicability guidance; adaptive governance; product and continuous-delivery practices | [Published release — 09/21/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/vNext) |
| Requirements CLI v1.2 | Nonfunctional-requirement generation, quality-attribute mapping, acceptance-criteria scaffolding, human-review gates, and classification evaluation | [Published release — 09/18/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/v1.2.0-requirements-cli) |
| Requirements CLI v1.1.0 | Ambiguity detection, readiness checks and generation of Given/When/Then test scenarios from requirements | [Published release — 03/11/2026](https://github.com/mirichard/pm-tools-templates/releases/tag/v1.1.0-requirements-cli) |
| v0.4.0 — Enhanced Security & Productivity | Portfolio management templates, benefits tracking, sample project documents and dependency security fixes | [Published release — 10/05/2025](https://github.com/mirichard/pm-tools-templates/releases/tag/v0.4.0) |
| v0.3.0-mvp-288 — Template Customization Web MVP | Browser editors for five templates, field validation, Markdown downloads and side-by-side comparison of saved versions | [Published release — 08/10/2025](https://github.com/mirichard/pm-tools-templates/releases/tag/v0.3.0-mvp-288) |
| v2025.08.08 — Canonical Paths + CI Improvements | Standard template paths, a command-line template selector and automated checks for broken links and anchors | [Published release — 08/08/2025](https://github.com/mirichard/pm-tools-templates/releases/tag/v2025.08.08) |
| v2.1.0 — Enhanced Template Browser with Quality Scoring | Template quality scores based on metadata, sorting by score and suggestions for related templates | [Published release — 08/05/2025](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.1.0) |

Releases are listed by publication date (UTC), newest first. [Historical tags](docs/release-versioning.md#reconciled-identifiers) mix project versions, component versions and dates. For example, `v0.4.0` was published after `v2.1.0`.

**v2.3.0 (vNext) closeout** — [#1266](https://github.com/mirichard/pm-tools-templates/issues/1266#issuecomment-5755321786) closed on September 21, 2026 after verification of the tag, final workflows and announcement. That record left Project status unverified. The migration established canonical paths and cross-references. The [compatibility policy](docs/domain-navigation-and-legacy-paths.md) retains legacy paths through vNext and at least the next major release.

## Merged changes and accepted work

**v2.5.1 — December 26, 2026.** The patch includes the [security remediation #1861](https://github.com/mirichard/pm-tools-templates/issues/1861), [provider approval and credential controls #1893](https://github.com/mirichard/pm-tools-templates/issues/1893), public usability and reliability fixes. See [published notes and exact-commit checks](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1) and the [announcement](https://github.com/mirichard/pm-tools-templates/discussions/1929). This release does not add v2.6.0 functionality or revive deferred stakeholder analysis.

**v2.5.0 — December 21, 2026.** The [release plan #1556](https://github.com/mirichard/pm-tools-templates/issues/1556) and [owner acceptance #1564](https://github.com/mirichard/pm-tools-templates/issues/1564) cover three outcomes. Unified search ([PR #1746](https://github.com/mirichard/pm-tools-templates/pull/1746)), guided Project Charter drafting and download ([PR #1747](https://github.com/mirichard/pm-tools-templates/pull/1747)) and local transcript requirements extraction ([PR #1749](https://github.com/mirichard/pm-tools-templates/pull/1749)) shipped together. Link-check maintenance ([#1472](https://github.com/mirichard/pm-tools-templates/issues/1472), [PR #1751](https://github.com/mirichard/pm-tools-templates/pull/1751)) supported the release.

**v2.4.0 and earlier.** The [v2.4.0 closeout](docs/releases/v2.4.0-closeout.md) records acceptance of the Design Thinking and Lean Startup journeys (#57/#58) and sanitized contribution and feedback (#319, #63 and #1383). The following table also identifies earlier implementation records.

| Work | Acceptance / current position | Evidence |
| --- | --- | --- |
| Browser-based template customization — #75 | Completed and accepted in Sprint 1: draft retention, save/reopen recovery, validation and export across five editors | [Merged PR #1381](https://github.com/mirichard/pm-tools-templates/pull/1381) · [Acceptance record](demos/288-template-customization/ACCEPTANCE.md) · [Closed issue #75](https://github.com/mirichard/pm-tools-templates/issues/75) |
| Issue-management intake and validation — #1367 | Completed in Sprint 1 after external UAT and an actual successful scheduled issue-type sweep | [Merged PR #1368](https://github.com/mirichard/pm-tools-templates/pull/1368) · [Scheduled run](https://github.com/mirichard/pm-tools-templates/actions/runs/36241475787) · [Closed issue #1367](https://github.com/mirichard/pm-tools-templates/issues/1367) |
| Outcome roadmap and backlog mapping | Mapping and reconciliation accepted; #78 and bounded #1383 completed in v2.4.0 | [Merged PR #1382](https://github.com/mirichard/pm-tools-templates/pull/1382) · [Issue #78](https://github.com/mirichard/pm-tools-templates/issues/78) |
| README entry-point redesign | Catalog, selection-guide and beginner-kit routes; resource-use instructions and separate software prerequisites | [Merged PR #1269](https://github.com/mirichard/pm-tools-templates/pull/1269) |
| Catalog-domain export | Implemented September 19, 2026. All 139 catalog entries at [vNext](https://github.com/mirichard/pm-tools-templates/blob/febdf847cd8842fd3929973360b14d27b4513b81/templates/templates.json) and all 150 at the [December 23 review](https://github.com/mirichard/pm-tools-templates/blob/9aeca4a0e371a1812c3d5023a4651270024368ca/templates/templates.json) had a domain value. The original vNext acceptance scope remains unchanged. | [Reconciliation #711](https://github.com/mirichard/pm-tools-templates/issues/711) · [PR #1188](https://github.com/mirichard/pm-tools-templates/pull/1188) closed without merge · [PR #1250](https://github.com/mirichard/pm-tools-templates/pull/1250) merged |

## Current delivery snapshot

The capture time applies to the synchronized tables. The [workflow history](https://github.com/mirichard/pm-tools-templates/actions/workflows/roadmap-sync.yml) also includes successful checks with no data changes. The December 23 snapshot flagged v2.6.0 assignments #1755–#1763 while v2.5.1 was the draft. Those feature assignments are intentional; the [version manifest](release.json) now targets v2.6.0. The synchronization workflow refreshes generated status and drift records. [#1162](https://github.com/mirichard/pm-tools-templates/issues/1162) retains Sprint 6 for history with no release milestone.

For [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763), both the Product Roadmap and sprint board now record **In Review / Validation** (December 30, 2026), replacing the earlier **In Progress** / **In Review / Validation** mapping under the [prior review workflow](https://github.com/mirichard/pm-tools-templates/issues/1560#issuecomment-7890244095). The December 25 owner disposition is recorded; the issue stays open for scheduled evidence and decision reconciliation. Independent human reference validation remains a downstream acceptance gate.

<!-- roadmap-sync:start -->
Snapshot updated at: 2026-12-30T20:49:28.063Z (UTC).

[Latest synchronization checks](https://github.com/mirichard/pm-tools-templates/actions/workflows/roadmap-sync.yml) — includes successful checks with no data changes. A check does not publish to main until its PR is merged.

Snapshot fingerprint: `32b4abfd7224421801cae87a675274bc700a92c55b89f3dfc59cc10884277ee3`. Values are copied from issues and Projects, not inferred acceptance or release claims.

| Sprint | Issue | Issue state | Board status | Release milestone |
| --- | --- | --- | --- | --- |
| Sprint 2 | [#57](https://github.com/mirichard/pm-tools-templates/issues/57) — Task: Complete Design Thinking template navigation and acceptance | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 2 | [#58](https://github.com/mirichard/pm-tools-templates/issues/58) — Task: Complete Lean Startup kit navigation and acceptance | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 1 | [#75](https://github.com/mirichard/pm-tools-templates/issues/75) — Story: Complete the browser-based template customization workflow | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 1 | [#78](https://github.com/mirichard/pm-tools-templates/issues/78) — Story: Roadmap Publication &amp; Community Engagement Platform | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 5 | [#103](https://github.com/mirichard/pm-tools-templates/issues/103) — Story: UX-101: Interactive Getting Started Tutorial | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 4 | [#104](https://github.com/mirichard/pm-tools-templates/issues/104) — Story: UX-201: Unified Search Across All Documentation | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 3 | [#319](https://github.com/mirichard/pm-tools-templates/issues/319) — EPIC: Community &amp; Feedback Ecosystem | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 6 | [#1160](https://github.com/mirichard/pm-tools-templates/issues/1160) — &#91;v2.5.0&#93; Requirements extraction from elicitation transcripts | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 6 | [#1162](https://github.com/mirichard/pm-tools-templates/issues/1162) — Story: Stakeholder register with optional sentiment and stance analysis (deferred) | Open | Paused | — |
| Sprint 1 | [#1367](https://github.com/mirichard/pm-tools-templates/issues/1367) — Bug: Resolve intake and validation gaps found in issue-management UAT | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 1 | [#1384](https://github.com/mirichard/pm-tools-templates/issues/1384) — Story: Keep repository roadmap documentation and planning views synchronized | Closed (completed) | Done | [v2.4.0 — Now Epics Sprints 1–3](https://github.com/mirichard/pm-tools-templates/milestone/35) |
| Sprint 6 | [#1472](https://github.com/mirichard/pm-tools-templates/issues/1472) — Bug: Link-check CI gates do not detect broken file-path links | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 3 | [#1483](https://github.com/mirichard/pm-tools-templates/issues/1483) — Validate reusable-plan imports into Jira and Asana before custom development | Closed (not_planned) | Done | [None](https://github.com/mirichard/pm-tools-templates/milestone/37) |
| Sprint 6 | [#1556](https://github.com/mirichard/pm-tools-templates/issues/1556) — Task: Plan, validate and release v2.5.0 — Find and apply a template | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 4 | [#1559](https://github.com/mirichard/pm-tools-templates/issues/1559) — Task: Define unified-search corpus, query fixtures and acceptance measures | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 4 | [#1560](https://github.com/mirichard/pm-tools-templates/issues/1560) — Task: Implement and validate unified documentation and template search | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 5 | [#1561](https://github.com/mirichard/pm-tools-templates/issues/1561) — Task: Define first-use tutorial, progress behavior and acceptance measures | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 5 | [#1562](https://github.com/mirichard/pm-tools-templates/issues/1562) — Task: Implement and validate the guided first-template journey | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 6 | [#1563](https://github.com/mirichard/pm-tools-templates/issues/1563) — Task: Validate v2.5 combined journey and resolve release defects | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 6 | [#1564](https://github.com/mirichard/pm-tools-templates/issues/1564) — Task: Prepare v2.5 release notes, checks and approval package | Closed (completed) | Done | [v2.5.0 — Find and apply a template](https://github.com/mirichard/pm-tools-templates/milestone/38) |
| Sprint 8 | [#1758](https://github.com/mirichard/pm-tools-templates/issues/1758) — Story: &#91;v2.6.0&#93; Build editable analytics project plan and tailoring guidance | Open | Todo | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |
| Sprint 7 | [#1759](https://github.com/mirichard/pm-tools-templates/issues/1759) — Story: &#91;v2.6.0&#93; Define analytics requirements and data design templates | Open | Todo | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |
| Sprint 9 | [#1760](https://github.com/mirichard/pm-tools-templates/issues/1760) — Story: &#91;v2.6.0&#93; Demonstrate analytics delivery journey and publish kit navigation | Open | Todo | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |
| Sprint 8 | [#1761](https://github.com/mirichard/pm-tools-templates/issues/1761) — Story: &#91;v2.6.0&#93; Produce evidence-linked data quality readiness report | Open | Todo | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |
| Sprint 7 | [#1762](https://github.com/mirichard/pm-tools-templates/issues/1762) — Story: &#91;v2.6.0&#93; Create data quality readiness assessment and remediation workflow | Open | Todo | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |
| Sprint 7 | [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763) — Spike: &#91;v2.6.0&#93; Compare deterministic profiling and AI-assisted assessment | Open | In Review / Validation | [v2.6.0 — Analytics Project Starter Kit](https://github.com/mirichard/pm-tools-templates/milestone/39) |

[Full status and drift report](backlog/roadmap-status.md). 1 drift flag(s) require review.

<!-- roadmap-sync:end -->

## Current outcome map

The [Product Vision and evidence guidance](backlog/product-goal.md), approved September 28, 2026, sets the benchmark for product candidates. An outcome groups related work. Each issue retains its own parent, priority, acceptance criteria and scheduling decision.

[Product Roadmap project](https://github.com/users/mirichard/projects/11) · [Synchronized issue and Project values](backlog/roadmap-status.md#issue-and-project-values) · [Dated decisions and corrections](backlog/roadmap-alignment.md#current-decisions-and-corrections)

| Outcome | Delivered work or scope | What remains |
| --- | --- | --- |
| **O1 — Find and customize templates** | Browser customization (#75) shipped in v2.4.0. Unified search ([#104](https://github.com/mirichard/pm-tools-templates/issues/104)) and guided drafting for the Project Charter only ([#103](https://github.com/mirichard/pm-tools-templates/issues/103)) shipped in v2.5.0. | Discovery [#323](https://github.com/mirichard/pm-tools-templates/issues/323), navigation [#69](https://github.com/mirichard/pm-tools-templates/issues/69) and broader onboarding [#284](https://github.com/mirichard/pm-tools-templates/issues/284) remain open. |
| **O2 — Apply practical PM guidance** | Design Thinking and Lean Startup (#57/#58) shipped in v2.4.0. Local extraction and review of transcript requirements ([#1160](https://github.com/mirichard/pm-tools-templates/issues/1160)) shipped in v2.5.0. | The [v2.6.0 plan](#approved-v260-direction--december-21-2026) covers #1755 and its child epics #1756/#1757. Role suites #47/#49/#50 and industry guidance #64 remain separate. |
| **O3 — Use supported integrations** | The open assessments under [#318](https://github.com/mirichard/pm-tools-templates/issues/318) cover existing guidance and tools. | Review Power Automate [#59](https://github.com/mirichard/pm-tools-templates/issues/59), Zapier [#60](https://github.com/mirichard/pm-tools-templates/issues/60) and the Excel starter [#62](https://github.com/mirichard/pm-tools-templates/issues/62). The API and synchronization proposals [closed as not planned](#historical-planning-decisions). |
| **O4 — Contribute and influence priorities** | The v2.4.0 contribution and feedback scope under [#319](https://github.com/mirichard/pm-tools-templates/issues/319) covered sanitized files and text. Related work included #63, #78, #1383 and #1384. | Restricted originals [#1546](https://github.com/mirichard/pm-tools-templates/issues/1546), participation enhancements [#1481](https://github.com/mirichard/pm-tools-templates/issues/1481) and opt-in analytics [#1480](https://github.com/mirichard/pm-tools-templates/issues/1480) remain deferred. [#77](https://github.com/mirichard/pm-tools-templates/issues/77) belongs to #1480. |
| **O5 — Make traceable value decisions** | Benefits and reporting guidance supports [#320](https://github.com/mirichard/pm-tools-templates/issues/320) and its child [#341](https://github.com/mirichard/pm-tools-templates/issues/341). | Define a measurable outcome with reproducible calculations before expanding the scope. |
| **O6 — Automate bounded PM workflows** | Under [#365](https://github.com/mirichard/pm-tools-templates/issues/365) (#367–#383), [#379](https://github.com/mirichard/pm-tools-templates/issues/379) is a discovery proposal for a local, human-reviewed register of risks, assumptions, issues and dependencies (RAID). Each entry would link to evidence in explicitly sanitized text. | Discovery depends on the mapping contract in [#367](https://github.com/mirichard/pm-tools-templates/issues/367). Implementation has no approval. |
| **O7 — Use trustworthy AI insights** | The owner canceled the sponsor-approval study [#1379](https://github.com/mirichard/pm-tools-templates/issues/1379). [#523](https://github.com/mirichard/pm-tools-templates/issues/523) remains open for its broader scope. | #92 and #105 remain deferred. Legacy recovery [#1329](https://github.com/mirichard/pm-tools-templates/issues/1329) remains paused. The [analytics decision](#approved-v260-direction--december-21-2026) is independent. |
| **M1 — Maintain repository reliability** | Issue intake #1367 and link checks [#1472](https://github.com/mirichard/pm-tools-templates/issues/1472) are complete. See [#1861](https://github.com/mirichard/pm-tools-templates/issues/1861) for security corrections after publication. | Triage confirmed security and continuous integration defects separately from feature delivery. |

The [outcome register](backlog/roadmap-alignment.md#outcome-register) preserves the September 24 baseline of 60 then-open issues and dated updates. Use the synchronized report for status at capture time and individual issues for subsequent decisions. A planning horizon, a board status and a sprint assignment answer different questions.

## Outstanding follow-up

| Item | Current position | Next decision or action |
| --- | --- | --- |
| Stakeholder sentiment and stance [#1162](https://github.com/mirichard/pm-tools-templates/issues/1162) | The owner deferred the entire proposal. [PR #1750](https://github.com/mirichard/pm-tools-templates/pull/1750) closed without merging. The standalone stakeholder register remains available. | Keep the work paused with no delivery version or date. The retained Sprint 6 assignment records history only. |
| Restricted originals [#1546](https://github.com/mirichard/pm-tools-templates/issues/1546) | Intake remains limited to sanitized files and text. | Handling restricted originals requires a separate approval before scheduling. |

## Unscheduled candidates

These examples have no approved delivery date. The [status report](backlog/roadmap-status.md#issue-and-project-values) includes other discovery candidates.

| Candidate | Intended outcome | Scope reference |
| --- | --- | --- |
| Deterministic risk scoring | Research a risk taxonomy, template and explainable scoring rules without making predictive claims. | [#1161](https://github.com/mirichard/pm-tools-templates/issues/1161) |
| Release management workflow | Explore a project manager’s release workflow separately from the repository’s existing release automation. | [#373](https://github.com/mirichard/pm-tools-templates/issues/373) |

## Historical planning decisions

The owner closed bidirectional requirements consistency [#1159](https://github.com/mirichard/pm-tools-templates/issues/1159), the API and synchronization epic [#325](https://github.com/mirichard/pm-tools-templates/issues/325) and related work [#61](https://github.com/mirichard/pm-tools-templates/issues/61), [#76](https://github.com/mirichard/pm-tools-templates/issues/76), [#290](https://github.com/mirichard/pm-tools-templates/issues/290), [#385](https://github.com/mirichard/pm-tools-templates/issues/385) and [#386](https://github.com/mirichard/pm-tools-templates/issues/386) as **not planned**. These decisions supersede the earlier integration queue.

## Approved v2.5.0 direction — October 30, 2026

**Original target** January 22, 2027 · **Actual publication** December 21, 2026. The [release plan #1556](https://github.com/mirichard/pm-tools-templates/issues/1556) expanded the initial two stories to include local transcript requirements. The [three accepted outcomes](#merged-changes-and-accepted-work) supersede the forecast.

<details>
<summary>October forecast and original two-story estimate (superseded)</summary>

**Product Goal:** Help a PM find an appropriate template and successfully apply it to a real project.

Original target **January 22, 2027**, subject to readiness. [Release plan #1556](https://github.com/mirichard/pm-tools-templates/issues/1556) · [Milestone](https://github.com/mirichard/pm-tools-templates/milestone/38) · [Sprint project](https://github.com/users/mirichard/projects/12).

| Sprint | Dates | Candidate outcome |
| --- | --- | --- |
| Sprint 4 | Nov 9–29, 2026 | #104 / #323: relevant search across an agreed content boundary |
| Sprint 5 | Nov 30–Dec 20, 2026 | #103 / #284: guided selection, completion and download |
| Sprint 6 | Dec 21, 2026–Jan 10, 2027 | Combined journey acceptance, defects, accessibility/mobile and release preparation |

The owner approved three consecutive three-week sprints with separate [Sprint 4](https://github.com/users/mirichard/projects/12/views/6), [Sprint 5](https://github.com/users/mirichard/projects/12/views/7) and [Sprint 6](https://github.com/users/mirichard/projects/12/views/8) boards. January 11–22 was contingency only.

Six delivery packages covered the two selected stories and release tracker. Search #1559/#1560 accounted for 8–12 focused person-days, onboarding #1561/#1562 for 6–10, and integration and release #1563/#1564 for 4–7. The provisional 18–29-day estimate excluded parent rollups. Parallel discovery had a separate proposed allowance of 4–6 days. Staffing, holiday availability, acceptance and measurement lead times were unresolved at the time.

Approval covered direction and candidate allocation. Refinement still had to establish asset reuse, supported scope, acceptance criteria, dependencies and capacity. Parent epics remained separate. #62 was reserve only, #1482 was accepted and #1546 deferred.

The owner canceled the proposed parallel study under #523/#1379 on October 30. The #365 discovery proposal concerned reusable components and a statement-of-work/Charter input contract. Neither discovery effort gated publication. #1329 remained paused.

Project 12 retains the original `Sprint` calendar for v2.4 history and the `v2.5 Sprint` calendar for the overlapping planning dates. Synchronization checks both calendars for conflicting assignments.

</details>

### September planning baseline

<details>
<summary>September 24–26 decisions and original queue (superseded)</summary>

No GitHub milestones were open at the September 24 review. The vNext and Sprint 15 milestones had closed. Historical dates on older issues carry no current delivery commitment. The table preserves the September 26 decisions, including the later canceled #61 and #1379 proposals.

| Horizon | Work | Boundary |
| --- | --- | --- |
| **Sprint 1 — added scope** | [#1384](https://github.com/mirichard/pm-tools-templates/issues/1384): repository-wide documentation/usability synchronization | The owner added this scope on 09/26/2026. Implementation and activation required acceptance. |
| **Sprint 1 — Done** | #75 template customization; #1367 issue-management acceptance; #78 roadmap reconciliation | Accepted leaf work; completion does not close parent epics or create a release. |
| **Next / sprint reserves** | #57 and #58 content navigation; #63 contribution workflow remains in the preparation queue | #57/#58 are reserves, not Sprint 1 commitments. Select scope and capacity before starting. |
| **Next — integration preparation** | #59, #60, #62: guidance validation; #61: bounded API decision spike | A spike recommendation does not authorize a new service. |
| **Research — separate from Sprint 1 delivery** | #523 → #1379 AI-assisted sponsor-approval review | Evidence-gathering only; no AI benefit or product readiness claim. |
| **Paused / retained recovery** | #1329 and #1293/#1298/#1372–#1376; draft PRs #1377/#1378 | No Sprint assignment. Resume only for explicitly selected reuse; existing applicable acceptance gates remain. |
| **Later** | Remaining epic/story proposals and #64 | Refine outcomes, resolve overlap and confirm dependencies before promotion. |
| **Discovery / ongoing** | Research candidates at that review; #198/#1313/#1314 operational records | Neither category is a delivery commitment or product-throughput measure. |

[Now Epic Sprints](https://github.com/users/mirichard/projects/12) recorded September 25–October 18, 2026 as the Sprint 1 planning dates. Later release decisions superseded the original forecast. Completing a child issue did not establish delivery of the entire epic.

</details>

### AI research decision and resumption conditions

**Study canceled October 30, 2026.** The owner stopped preparation, participant requests and evaluation for [#1379](https://github.com/mirichard/pm-tools-templates/issues/1379) because the value case was insufficient. The decision did not establish whether AI improves review quality or effort. [#523](https://github.com/mirichard/pm-tools-templates/issues/523) remains open for its broader scope. A replacement would require a revised value case and separate approval.

The superseded proposal compared ordinary project-plan review, a checklist and a checklist with AI assistance for sponsor approval. It would have measured effort including verification, coverage and defensibility against source evidence, with a human decision-maker. The [readiness audit](https://github.com/mirichard/pm-tools-templates/blob/162ff1ba235960ca574ae48734058d2fee9845af/research/1379-sponsor-approval/readiness-audit-2026-09-26.md) covered synthetic tests of the procedure only.

**Legacy recovery remains paused.** [#1329](https://github.com/mirichard/pm-tools-templates/issues/1329) retains #1293, #1298 and #1372–#1376. [PR #1377](https://github.com/mirichard/pm-tools-templates/pull/1377) and [PR #1378](https://github.com/mirichard/pm-tools-templates/pull/1378) closed without merging. Any reuse requires explicit selection and applicable acceptance checks, including predictive-model checks for predictive claims. This work is independent of [#1763](https://github.com/mirichard/pm-tools-templates/issues/1763).

## Historical proposals

The previous roadmap is preserved as a historical record in Git history only. Its 2025–2026 phase schedules, speculative architecture, staffing and budgets, adoption and revenue targets, and blockchain/AR/VR proposals are not carried forward as current commitments. The legacy product backlog is likewise preserved as a historical reference in Git history only.

On 09/24/2026, the owner retired the following proposals as **not planned**: #321, #328, #331–#337, #339–#340, #342–#346, and overlapping stories #93–#96. The [retirement record](https://github.com/mirichard/pm-tools-templates/issues/321) and individual issue comments preserve the rationale. This is a scope decision, not a delivery claim. Existing software security and maintenance obligations, AI recovery [#1329](https://github.com/mirichard/pm-tools-templates/issues/1329), and the unscheduled research candidates above remain separately tracked. Other backlog proposals require their own disposition.

## How to read and maintain this roadmap

- **Released** means the published release notes include the work.
- **Merged** means the change entered the target branch. The pull request records that integration.
- **Accepted** means the owner or designated reviewer verified the agreed scope. Check the acceptance record separately from publication or deployment.
- **Outstanding follow-up** identifies a documented gap or deferred decision without assigning a date.
- **Unscheduled candidate** identifies an option without an approved delivery commitment.
- Record approved scope, acceptance criteria, dependencies, and scheduling in the relevant issue or milestone before presenting a candidate as planned delivery.
- Issues record scope, acceptance and parent relationships. Projects hold planning fields. The [synchronization workflow](docs/roadmap-sync.md) proposes updates to generated sections and reports discrepancies. Maintainers decide strategy, priority, acceptance and remaining scope. New issues require triage before joining Now or Next.

## Feedback

[Start a discussion](https://github.com/mirichard/pm-tools-templates/discussions) about priorities or [open an issue](https://github.com/mirichard/pm-tools-templates/issues/new/choose) describing the user problem, intended outcome, and evidence that would demonstrate success.
