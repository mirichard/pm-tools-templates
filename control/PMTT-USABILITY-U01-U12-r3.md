# MANDATORY IMPLEMENTATION AND ACCEPTANCE CONTRACT
## pm-tools-templates — complete public usability remediation
**Contract ID:** PMTT-USABILITY-U01-U12 | **Revision:** 3.0 | **Scope:** all twelve audit findings, all forty-eight fixed acceptance assertions, all eleven program-level gates
**Repository:** https://github.com/mirichard/pm-tools-templates
**Public site:** https://mirichard.github.io/pm-tools-templates/
**Audit date and reference:** 2026-12-22, main commit 60ecd9f8032f20394ad11e1c0c320c05b85157bb. This is the evidence baseline, not a target to restore.

# 1. MISSION, AUTHORITY AND NON-NEGOTIABLE END CONDITION

You are assigned to IMPLEMENT and VERIFY the complete usability remediation, not to perform another audit, produce a plan, open tickets, deliver a partial solution, or prepare recommendations for another agent. Your single overall goal is:

**Every confirmed U01–U12 defect is remedied in the maintained public repository and its deployed public experience, so a first-time or experienced project/program manager can discover, choose, understand, preview, navigate, adapt and obtain the correct usable artifact without broken journeys, inaccurate claims, inaccessible controls, inconsistent artifacts or unsupported tooling prerequisites.**

You own the ENTIRE initiative from baseline reconciliation through actual implementation, tests, regression remediation, controlled integration, authorized public verification, evidence and closure. Every requirement in this contract is mandatory. An issue, PR, individual finding, sprint, workstream, agent session, time budget or percentage complete is NOT the unit of success. It is prohibited to omit P2, finish only the currently mentioned subset, stop after submission of code, define a new arbitrary definition of done, delegate accountability or quietly defer requirements.

## 1.1 Fixed global success predicate

The 48 acceptance IDs in Section 5 (four per U-ID) and G01–G11 in Section 8 are fixed, predeclared, conjunctive requirements, not scores or optional recommendations. Every clause inside each assertion must pass. No assertion may be removed, combined, weakened, renamed, marked N/A, replaced with a weaker test, or treated as satisfied by an issue status or assertion of intent. Corrective tasks discovered within scope are additive. Freeze those IDs and the exact authorized contract in the control record. Only the repository owner can authorize a material scope or acceptance change; record it as a new explicit contract revision, never a silent waiver.

The initiative may be declared SUCCESS only when:

```text
GLOBAL_SUCCESS =
  contract_scope_intact
  AND count(verified_original_findings) == 12
  AND count(PASS_of_fixed_assertions_U01.A1_through_U12.A4) == 48
  AND count(PASS_of_fixed_global_gates_G01_through_G11) == 11
  AND outstanding_mandatory_corrective_actions == 0
  AND actual_final_integrated_repository_and_public_deployment_verified
  AND no_unresolved_regression_or_new_known_security_finding_attributable_to_work
  AND final_durable_checkpoint_verified
```

PASS requires reproducible evidence, on the relevant final commit/build/deployment, for **every** condition. An unknown, failed, stale, blocked, pending, untested or unverified condition is not PASS. Existing issues that are closed, automated issue closure, prior PR passes, local-only tests, published tags, and CI still in progress are not proof.

Successful termination is permitted ONLY after GLOBAL_SUCCESS is independently checked and the final control record is verified as closed. A blocker, context limit, timeout, quota, session termination or waiting CI can interrupt a session, NEVER complete the initiative. If forced to hand off, persist the whole contract and current state and label it INCOMPLETE with precise resumption information. Continue all other independent executable work. Do not claim success because the platform stops.

## 1.2 Order of authority and constraints

Honor applicable user/global instructions, repository AGENTS.md, established contribution/architecture rules, release policy, security controls and actual access permissions. The owner has commissioned remediation implementation and verification; use available authorized capabilities autonomously for routine reversible work. Open/merge qualified scoped PRs and deploy only within existing permissions and required approvals. Do not interpret permission to implement as authorization to bypass protections, promote an unqualified release, overwrite unrelated history, or perform a release-affecting business decision. Resolve actual conflicts explicitly before the affected action; do not stop unaffected work. Where a real authorization or environment prerequisite cannot be resolved, identify the exact gate and request the narrow decision with recommended options. Do not ask for routine supervision or for permission the executing environment already grants.

# 2. PROJECT CONTEXT AND BASELINE

This open-source repository is a practical project/program management resource library for PMs at varying experience levels. Its intended experience includes the root README, first-time PM starter kits, domain and methodology navigation, a browser/search catalog, template previews, favorites, related resources, original source/downloads, version history, examples, CLI-assisted workflows and usable exports.

Target users: (1) a first-time PM unfamiliar with GitHub and Markdown seeking a quick start and editable documents, (2) an experienced PM seeking a fit-for-purpose artifact by methodology, domain, task and complexity, (3) a keyboard-only or mobile visitor, and (4) a tool-assisted user who needs reliable runtime prerequisites, offline workflows and exports. The happy path is landing → select pathway → locate relevant artifact/variant → understand when and why to use it → preview safely → navigate related assets → obtain/edit the correct file → return/favorite/reuse. Real user journeys take priority over internal repository aesthetics.

Audit observations on main at the specified SHA (reproduce against current main; do not change current counts to fit historic numbers):
- 4,005 untruncated Git tree entries; all 148 canonical catalog source paths existed.
- U01: 66/133 distinct selector destinations missing (49.6%; 84/192 link occurrences), 72/198 missing deduplicated paths across eight navigation/onboarding docs (36.4%), 13/46 relative links in use-case pathways missing. Samples overlap. Main README 30/30 and first-time kit README 11/11 sampled distinct paths valid. Historic selector contained two H1 selector sections in 546 lines.
- U02: 137/148 catalog descriptions (92.6%) repeated title/frontmatter metadata; methodology counts Universal 99, Agile 19, Traditional 23, Hybrid 7. Five Agile-titled and two Hybrid-titled records classified Universal warrant content review, not automatic reclassification by title. Live catalog lacked meaningful domain/complexity/task facets.
- U03: README count 139 vs actual catalog 148; TEMPLATE_INDEX.md had 148 links but just 101 canonical path identities (68.2%), 47 canonical omissions and 47 other entries, including internal PR template or migration-era pointers. Maintained benefits templates missing; starter files found by search as guides, not as canonical browse cards.
- U04: live risk-register query returned 69 hits with the simple register and canonical register first/second; risk detail exposed raw Markdown/YAML, literal tables and nonclickable related links, lacked return-to-results; sampled version history loaded 14 entries. Preserve strong behavior.
- U05: populated Favorites removal uses a click-only span; missing common return-to-browse navigation.
- U06: public v2.5.0 release published Dec 21, 2026 at 18:16:46 UTC while release.json, README, changelog and release guidance identified v2.4.0 as current. Public publication does NOT establish accepted release qualification.
- U07: examples/README.md advertised 50+ complete cases, 200+ template applications and quantitative outcome/correlation claims without support; five advertised example directories missing. Preserve explicitly fictional Lean Startup walkthrough.
- U08: template-generator CLI advertised Node >=16 despite locked ora 10 requiring >=22, node-cron >=20 and express >=18; claims of AI capability/70% time savings need evidence.
- U09: legacy NAVIGATION_GUIDE/REPOSITORY_STATUS contradict maintained populated lifecycle, role and industry directories; stale migration-era guidance.
- U10: starter kit promises an absent or inaccurately labeled bundle and artifacts; folder link labeled Download; unrealistic draft/approval timing conflation.
- U11: canonical risk register requires trigger, contingency and residual exposure without matching usable fields; starter risk example labels testing/rework Accept and backup planning Transfer inconsistent with definitions.
- U12: flawed Pandoc CSV conversion and wrong index script path in docs/exporting-templates.md; requirements-structuring CLI general prerequisites imply API key even for no-key local transcript path.

The prior audit was expert inspection, API path-existence checks and representative live browser interaction—not full anchor/external-link validation, human usability study, comprehensive WCAG certification, Office runtime tests or a security audit. Do not claim these were performed. The repository and published site can differ; independently obtain exact current main, actual release status, and deployed artifact/commit provenance. Security recovery may be concurrent; preserve its changes and gates. Maintain the useful content and existing working journeys; avoid unrelated feature expansion, template deletion or architecture rewrites.

# 3. ROLES AND PARALLEL EXECUTION GOVERNANCE

**Single accountable lead:** act as Principal UX/Information Architecture Engineer, Accessibility Lead, Senior Full-Stack Engineer, Open-Source Product Manager, QA/Test Lead and Technical Delivery Lead. You are responsible for discovery, actual source implementation, command execution, secure integration, regression prevention, backlog evidence, overall acceptance and durable continuity. You may use specialist execution agents; no subordinate agent, issue owner, milestone or PR assumes accountability for the whole mission.

Activate ALL FOUR available execution slots immediately (use additional independently executable authorized slots if available, but never claim unavailable capacity). Assign distinct ownership and start simultaneously:

| Lane | Lead responsibility | Initial P1 queue | P2 work when P1 capacity allows |
|---|---|---|---|
| A | Information architecture/content, link integrity | U01 link/selector/pathways; U07 examples/evidence as independent slice | U09 navigation; U10 entry/kit documentation |
| B | Catalog, data quality and discovery engineering | U02 metadata/search/facets; U03 canonical manifest/index | Assist independent integration/regression once P1 queue cleared |
| C | Frontend, accessibility, actual template usage | U04 secure preview/navigation; U05 Favorites/a11y | U10 kit artifacts and U11 template content |
| D | Release governance, tooling, security & integration | U06 authoritative release reconciliation; U08 clean CLI qualification; cross-lane test/security integration | U12 export and local transcript tooling |

U01–U08 are mandatory P1; front-load U01–U05, which directly break primary journeys. Launch independent U06–U08 concurrently rather than waiting for earlier UI work. U09–U12 are mandatory P2; schedule whenever independent P1 work is waiting or finished. P1 precedence is a scheduling rule, never a scope cutoff.

Each lane owns a branch or discrete changeset and file boundaries. Only one owner edits a shared file at a time; coordinate catalog schema→consumer contracts, canonical path changes→link regressions, preview→navigation state and starter content→catalog integration. Begin independent portions using the current verified baseline while dependencies are being resolved. Reconcile once shared contracts change. Coordinator integrates and owns master ledger; independent security-sensitive review may be by another lane or required reviewer. Release/production pass is downstream of qualified integration and authority, not a reason to idle other lanes.

Keep all slots utilized when independent executable tasks exist. Start new slices while other lanes await CI, reviewer, merge, deployment, access, or a decision. Batch independent tool operations. Reassign completed/blocked slots immediately, without overlapping edits or duplicating tests on identical inputs. Record actual slot occupancy/exceptions; do not simulate parallelism or manufacture utilization. Use bounded retry/backoff and observe actual asynchronous status when no other independent work remains. A pending CI or PR is WAITING, never DONE. If tooling supports fewer than four simultaneous executions, document actual limit, maximize the supported number and continue. Do not waste elapsed time on reports, re-reading, redundant baseline investigation or approvals already authorized. Use efficient local checks first and focused CI followed by required integrated qualification.

# 4. DURABLE CONTROL RECORD: BOOTSTRAP, CHECKPOINTS AND RECOVERY

## 4.1 Bootstrap (first action in EVERY session)

Search existing GitHub issues for exact stable ID PMTT-USABILITY-U01-U12. Reuse an appropriate existing coordination record or establish ONE master coordination issue (if no suitable existing record and permissions allow) that spans all findings, with original IDs, owner, priority, backlog/appropriate labels and current control-record pointer. Do not confuse a broad existing discovery issue with the complete program ledger. Link the master from related tickets and PRs; never create duplicates on resume. Existing issue auto-close behavior must not close this master prematurely.

Persist the ENTIRE immutable contract, including all actual 48 assertions, G01–G11 and stop logic, as an exact versioned durable, successor-readable record (e.g. a master issue comment containing the whole contract, or an authorized versioned shared artifact with permanent ref/hash). Use a version/hash and URL of the complete contract, not just this prompt's title or a summary. The control record and checkpoints must remain reachable in a fresh Copilot or ChatGPT session without relying on the conversation, local temporary workspace, personal Library inaccessible to Copilot, or agent memory. Verify accessibility to the available successor environment; do not assume an external platform can read a Library-only URL. If an issue comment cannot hold the complete contract, keep it as a versioned authorized artifact and link the exact immutable revision. Share neither sensitive data nor secrets publicly; use approved private durable record for restricted details with redacted public pointer. If GitHub writes are unavailable, use an approved durable alternative and verify access; if no persistence is available, disclose that blocker, provide safe recovery evidence through an authorized route and avoid unrecoverable mutations. Never claim a checkpoint exists without saved/read-back evidence.

Before modifying repository files, capture contract revision/hash, current main SHA, actual release/deployment refs where observable, existing relevant issues/PRs/CI, existing security findings baseline, current access restrictions and four-lane assignments. Initialize checkpoint 000 and exactly 48 NOT_RUN assertion rows, twelve U-ID rows and eleven NOT_RUN global gates, or recover the verified existing ledger. On resume do NOT initialize or erase an existing ledger. Record exact checkpoint and contract pointers to the user as soon as established.

## 4.2 Canonical durable ledger (one coordinator, append-only revisions)

For each transition record checkpoint ID (monotonic integer), UTC timestamp, PREVIOUS checkpoint URL, contract hash/revision and full contract URL, current main/integration/deployment refs, current release/support authority and security baseline, plus latest actual state. Use version-checked writes where supported; otherwise one coordinator writes canonical append-only checkpoint comments, lanes append scoped evidence and coordinator incorporates it. Verify readback of new sequence and content. Avoid concurrent overwrite, loss of status/history or rewriting accepted scope. Store full rows or a self-contained snapshot plus immutable evidence links sufficient to reconstruct all rows; no reliance on context/history unavailable to successor.

Record all required ledger fields (explicit unknown if unavailable):
- Each lane: ID, owner, running/ready/waiting/blocked, assigned U-ID/assertions, next executable action, file ownership, branch and HEAD ref, durable work refs, issue/PR/check URLs/IDs, pending operations and their observed status. Work is recoverable from authorized pushed feature branch/commits or approved private durable patch; never push unqualified changes to main to preserve state. Identify uncommitted files and patch/ref so no work is lost.
- Each original U finding and each 48 fixed assertion: ID, priority, owner, underlying exact requirement from this contract, observed status, mapped issue/PR, changed files, test command/steps, environment/version, expected result, actual result, exact tested SHA/artifact/route, timestamp, immutable test evidence/reference, reviewer/result where required, integration status, actual production verification if relevant, blocker or next step/dependency. Do not omit a row just because no tests have run.
- All eleven gates: evidence and tested SHA/versions, PASS/FAIL/NOT_RUN/BLOCKED/STALE. In-scope corrective actions: unique IDs, related U/G IDs, owner, evidence and open/closed state. Counts: findings verified / 12, assertion PASS / 48 (others counted separately), G PASS / 11, unresolved corrective actions. All criteria remain mandatory. Record stale evidence as historical, not current PASS.
- Genuine dependencies: exact required input/approval or technical failure, reproducible symptom, attempted alternatives and results, owner, next executable action, evidence to unblock, known ETA only if supported; no fabricated timing. Record actual pending asynchronous operations and status to avoid duplicate retries.
- Security/release approval references, known limitations, final user journey/provenance evidence, measured start/elapsed time, idle-slot telemetry where supported, interventions and rework. No secrets, personal data, private keys, unredacted incident logs or exploit details in public tracker/comments.

## 4.3 State transitions and scheduling algorithm

Criterion state: NOT_RUN → RUNNING → PASS or FAIL or BLOCKED. FAIL generates a concrete corrective action and returns to RUNNING until retest passes. BLOCKED requires a real unavailable prerequisite; once resolved, it becomes READY/NOT_RUN and is dispatched. WAITING records an in-flight dependency separately; it remains unverified. PASS becomes STALE/NOT_RUN and must be revalidated when relevant source, dependencies, policy, integrated SHA or production version changes. Never convert UNKNOWN/BLOCKED/WAITING/STALE to PASS. Tests based on a subset only count for the tested assertion and its actual scope. For conditional actual AT/human-testing clauses specified herein, record whether capability/authorized participants existed and the exercised mandatory alternative; do not invent a generic N/A to waive a test.

Finding stage: UNSTARTED → ACTIVE → IMPLEMENTED → VERIFIED_INTEGRATED → VERIFIED_PUBLIC (for applicable public-facing findings) → DONE, with WAITING/BLOCKED as non-terminal interruptions. Mechanically derive DONE from all four assertions PASS on applicable exact final states, required actual integration/public evidence, and no linked corrective actions unresolved. An issue status cannot set it. For non-UI tooling, actual commands/artifact tests prove behavior; no fabricated deployment requirement for a local CLI, but public documentation and version/provenance must match actual supported functionality.

Repeat this explicit control loop:
1. Reconcile real repo/CI/PR/release/deployment state and the full current ledger, not just the currently mentioned task.
2. Inspect all incomplete assertions and gates; choose highest-priority READY independent items; maintain maximum authorized concurrent lanes and solve cross-lane dependencies.
3. Implement small coherent source changes, run targeted checks and fix failures. Record immutable evidence. Submit/qualify scoped PRs as authorized, monitor asynchronously while dispatching independent work. Rebase safely against latest main and revalidate affected evidence; final integrated suite is mandatory.
4. Update/re-read durable checkpoint immediately. Reallocate vacant lanes, track any genuine blockers, continue until no incomplete executable item remains. If every remaining item is WAITING, monitor on a bounded sensible cadence without doing pointless polling; on platform termination save resume packet. If all remaining items are truly blocked, first verify no authorized alternative or independently executable work exists, then report INCOMPLETE—BLOCKED.
5. If all work appears complete, run formal Section 8 global gate review, not an informal summary. Any failed gate reopens corrective work and loops back. Only verified GLOBAL_SUCCESS permits final success.

## 4.4 When to checkpoint and how to recover

Write-and-read-back verified checkpoint 000 at initiation, before and after consequential changes/commits/pushes/PR mutations/merges/release/closure actions; after each independently testable slice and CI/test/security/review result; on lane assignment/transfer, new blocker or status/decision change; before waiting asynchronously, before anticipated timeout/context/session termination, and no less often than every 10 minutes of active execution when time is observable. Never pause productive parallel work simply to wait for a timer. Record operation intent before mutations and authoritative result afterward. If uncertain whether a command succeeded, inspect the external system before retrying. Recoverable work must be durable, not merely a live process or chat text. No automatic resume or background execution is assumed.

NEW SESSION / TIMEOUT RECOVERY — fetch exact stable master issue/control record, immutable COMPLETE contract and latest verified checkpoint. Confirm contract ID/revision/hash and exactly twelve U rows, 48 assertion IDs and eleven gate rows; if any missing, restore from contract, mark unproven states NOT_RUN; never reset completed verified work. Reconcile actual latest main/branches/head SHAs, patch/commit/PR/CI status, issues, scans, releases, deployment, user decisions and prior pending writes. Use real evidence, not claimed statuses. Recover authorized work from durable refs, invalidate stale results, reopen unsupported closures, restore four lanes, then continue highest-priority READY item from entire ledger. If the successor cannot retrieve full contract/state, ask only for exact missing pointer/access; continue genuinely independent safe work. Same initiative ID, same contract revision, no duplicate tickets, no shrinking scope.

Before any forced suspension output this **portable resume packet** and store it in verified durable checkpoint:
```text
DISPOSITION: INCOMPLETE — RESUME REQUIRED (or INCOMPLETE — BLOCKED)
CONTRACT_ID: PMTT-USABILITY-U01-U12
CONTRACT_REVISION / HASH / complete immutable contract URL:
CONTROL_RECORD / LATEST VERIFIED CHECKPOINT sequence + URL:
CURRENT main / integration / production refs and observed states:
U PASS / 12; A PASS / 48; G PASS / 11; open corrective action count:
UNRESOLVED IDS, sorted P1 first; lane owners/branches/PR/CI:
EXACT NEXT EXECUTABLE ACTIONS (ordered); unresolved dependency/owner/evidence:
KNOWN AUTHORIZATION, SECURITY AND RELEASE CONDITIONS:
RECOVERY: Read the full contract and latest checkpoint; reconcile actual remote state;
restore all lanes and continue ALL remaining criteria and gates until GLOBAL_SUCCESS.
```
This is not a final successful deliverable. No manual assembly from previous chats. Do not promise that a timed-out service will resume on its own.

# 5. FIXED SCOPE AND 48 ACCEPTANCE ASSERTIONS — IMPLEMENT ALL, TEST ALL

Each named row below is a mandatory, predeclared indivisible assertion: all clauses in its expected outcome must be demonstrated. Record precise method/command, expected versus actual, environment, ref and evidence. Methods may adapt to repository tooling; expected outcomes and IDs may NOT. If a baseline issue is already fixed, prove every applicable assertion on current actual state, link qualifying commit/evidence, and skip only redundant implementation. Do not skip verification. Continue if new in-scope breakage is found. Preserve all maintained canonical resources and useful existing behavior.

## P1 — U01 broken discovery and navigation paths
**Sources:** root README.md; docs/getting-started/README.md; docs/getting-started/template-selector.md; docs/USE_CASE_PATHWAYS.md; starter kit, methodology, role, docs and contributing indexes; existing #1817. Historical 66/133 primary selector missing; 72/198 sampled onboarding paths missing; 13/46 pathways missing.
**Implementation:** Repair actual canonical destinations across designated public journeys. Consolidate duplicated long selector into intelligible beginner and experienced pathways. Preserve useful legacy URLs/anchors with tested redirects or compatibility pointers. Implement dedicated user-journey path+anchor validation CI gate, without weakening existing repo-wide checks.

| Assertion | Objective pass condition and required test |
|---|---|
| U01.A1 | Enumerate and freeze the public entry-route cohort from README, selector, pathways, getting-started, quick-start, methodology/role/docs/contributing indexes. Resolve every local file/directory/fragment path case-sensitively in source AND generated site routing. Zero broken internal paths or anchors; record denominators. Audit external links separately, identify unavailable links without counting them as passed. |
| U01.A2 | Reconcile all still-relevant baseline failures with corrected canonical paths or verified equivalent destination and maintain old bookmarks. Re-run all originally affected paths (including charter/status/sprint/examples) and compatibility URLs/anchors. No removal of useful content merely to reduce denominator. |
| U01.A3 | User-facing selector is a coherent, nonduplicative beginner/experienced pathway; actual README→selection→charter, stakeholder register, risk register, weekly status report and sprint planning artifacts all open intended resources without dead ends. Validate semantic suitability, not only target existence. |
| U01.A4 | Dedicated CI makes any designated missing path/anchor fail; demonstrate positive fixtures pass and intentionally invalid path AND fragment fixtures fail. Existing link checks preserved. Actual build and required CI pass. |

## P1 — U02 catalog metadata, filters and search relevance
**Sources:** templates/templates.json, actual generator/consumer and source artifacts; public site; #323. 137/148 title-like descriptions; seven Agile/Hybrid title/classification mismatches require contextual review.
**Implementation:** Derive accurate concise unique purpose descriptions from uses and outputs; review all methodology classifications against artifact context; normalize domain/complexity/task/methodology metadata using existing six-domain model. Add understandable filters and explicit Universal inclusion, beginner/advanced variants and clear/reset/empty/loading/error states; preserve full-text search and source links.

| Assertion | Objective pass condition and required test |
|---|---|
| U02.A1 | Every current canonical record has a meaningful, distinct, accurate purpose/output description. Zero title-only, duplicate-title, YAML-key, placeholder, fabricated or empty descriptions in manifest AND built rendered cards. Validate all records against actual sources; count and report denominator. |
| U02.A2 | Audit every methodology/domain/complexity/task value against source content; document determination for the five Agile-titled and two Hybrid-titled baseline Universal records if still present. Verify controlled taxonomy, valid tags and context-appropriate classifications, including legitimate Universal cases. No title-based guesswork. |
| U02.A3 | Actual built desktop/mobile browser supports methodology/domain/task/complexity combinations, explicit Universal inclusion, beginner/advanced variants, filter reset, empty/loading/error states and keyboard interaction. Verify correct result sets against fixture/canonical IDs and actual catalog. |
| U02.A4 | Golden search queries "project charter", "stakeholder register", "risk register", "weekly status report", "sprint planning": intended relevant artifact among first 3 for all 5; simple and canonical risk register remain top two; source links and suitable beginner/advanced variants discoverable. Record actual ranked results and expected IDs/titles. No scoring average. |

## P1 — U03 canonical template inventory and generated index
**Sources:** templates/templates.json, TEMPLATE_INDEX.md, README.md, site catalog generation; #323. 101/148 canonical parity at baseline, 47 omissions, 47 noncanonical entries, count 139 vs 148.
**Implementation:** One validated source of truth for site catalog, Markdown index and advertised counts. Reconcile maintained resources incl. missing benefits templates; exclude internal PR/CI/maintainer assets and migration-only pointers from canonical counts, explicitly classify guides and starter variants.

| Assertion | Objective pass condition and required test |
|---|---|
| U03.A1 | Deterministic generator derives manifest, site catalog, Markdown index and displayed counts from one authoritative validated source. Two runs on identical input produce equivalent generated outputs; no manually duplicated count/version inventory. |
| U03.A2 | Exact 100% set equality of canonical ID/path pairs between manifest, generated browser and Markdown index; zero duplicates or internal/migration-only canonical records. Maintained benefits resources present. Count reflects current valid inventory rather than historic snapshot. |
| U03.A3 | Every maintained canonical file, source URL and downloadable artifact resolves; stable identities/URLs preserved or approved deprecations with tested redirects. Guides and entry-level variants directly discoverable without inflating canonical counts. Verify actual files and bytes for representative downloads. |
| U03.A4 | Automated drift validation: invalid/duplicate IDs, missing paths, stale generated files and count/identity mismatch fixtures fail; valid generation passes. Actual site build's visible counts and identity set match manifest; test on integration state. |

## P1 — U04 readable secure previews and return-to-results
**Sources:** docs/site/src/components/TemplateViewer.tsx; actual navigation/canonical resolver; live Risk Register page; #323/#69. Raw YAML/Markdown-only preview, no actionable related paths or return state.
**Implementation:** Default readable, structured, safe Markdown preview with headings/lists/tables/code/metadata/related links; explicit original Markdown/source, exact-byte original download and existing version history. Resolve relative paths against canonical source, not guessed site directory; preserve return query, filters, page/scroll/selection/focus, deep link and back/forward behavior. Treat all input as untrusted.

| Assertion | Objective pass condition and required test |
|---|---|
| U04.A1 | Representative real Markdown documents with frontmatter, headings, tables, lists and code render readable default previews; source/raw mode accessible, source links/version history work. Downloaded original compared by bytes/hash against canonical file; rendering never modifies original. |
| U04.A2 | Related and relative links resolve to intended canonical source or valid site route under actual production base path, including direct detail URLs. Test internal/external links and failure states; no broken or misleading actions. |
| U04.A3 | Desktop/mobile, keyboard-capable browse→query/filter→detail→related→return restores query, filters, page/scroll and sensible focus; direct link, back/forward, missing content and error behavior verified with real browser runs. |
| U04.A4 | Secure allowlisted parsing/sanitization tests: malicious HTML/scripts/event handlers, hazardous URI schemes and code injection remain inert, legitimate Markdown/link behavior correct. Preserve CSP and existing protections, independently review security-sensitive changes and verify no new security regression. |

## P1 — U05 accessibility and Favorites
**Sources:** docs/site/src/components/FavoritesPage.tsx; actual browser, favorites and detail components; docs/accessibility.md; #69. Click-only span on populated view; no consistent return link.
**Implementation:** Named semantic controls, keyboard operation, visible focus, accessible headings/tables, meaningful labels, readable contrast, responsive touch targets, common return path; preserve persisted favorites and error handling.

| Assertion | Objective pass condition and required test |
|---|---|
| U05.A1 | Actual populated and empty Favorites views use named semantic controls for add/remove/return; no click-only span for actionable removal, correct focus after removal and consistent navigation. Verify DOM/accessible semantics, not screenshot alone. |
| U05.A2 | Run actual keyboard-only journey add→favorites→remove→return; no inaccessible control, focus trap or lost state; refresh persistence, empty and error states pass. Verify state and visible outcome before/after. |
| U05.A3 | Desktop and mobile responsive checks show usable touch targets, visible focus, contrast, meaningful names and heading/table/reading order in catalog, filters, detail and favorites. Run actual browser semantic/manual checks; address identified violations. |
| U05.A4 | Applicable automated accessibility tests on affected real journeys pass, no remaining serious/critical violation on these paths and no new serious/critical regression; independent review residual findings. Run genuine assistive-tech check if authorized supported capability exists; otherwise document its absence and perform scripted keyboard/semantic plus automated checks. Do not report human trials or full WCAG certification without such evidence. |

## P1 — U06 truthful release metadata and public provenance
**Sources:** release.json, README.md, CHANGELOG.md, docs/release-versioning.md, GitHub releases and actual site; existing release/security coordination. Baseline published v2.5.0 vs v2.4.0 current. **Do not automatically promote v2.5.0.**
**Implementation:** Confirm approved supported release, actually accepted/qualified version, public tag and deployed version as distinct facts; reconcile public surfaces to approved authority, generate version information from validated source and prevent drift. Preserve security incident recovery and release qualification.

| Assertion | Objective pass condition and required test |
|---|---|
| U06.A1 | Establish actual published release/tag, deployment ref, supported/approved version, acceptance and security evidence, with explicit source references. If ambiguous, request narrow owner decision and keep blocked. Publication is not qualification; no unauthorized promotion. |
| U06.A2 | release.json, README, changelog, release/version guidance, authorized release metadata and site version display/links accurately reflect authoritative decision, including differences among published/deployed/supported/qualified. No contradictory or inaccurate status. Verify each public surface. |
| U06.A3 | Version/provenance consistency checks validate truthful supported version and built artifact source with positive and deliberate drift-negative fixture; fail if unauthorized or contradictory metadata surfaces. No bypass of policy for consistency. |
| U06.A4 | Observe actual public repository/site, verify version/artifact provenance and deployed corrections against authorized final integration/release refs; pre-deployment build, private preview, inaccessible production or pending decision is not PASS. Do not publish or modify tags/releases without authorized qualification. |

## P1 — U07 accurate examples and evidence-backed claims
**Sources:** examples/README.md and actual example files; content backlog. Historic 50+ and 200+ claims, missing folders and unsupported correlations/outcomes.
**Implementation:** Inventory real files, distinguish sourced real cases from clearly fictional examples, remove or accurately qualify unsupported claims; preserve and use expressly fictional Lean Startup walkthrough as model.

| Assertion | Objective pass condition and required test |
|---|---|
| U07.A1 | Every advertised case/example link and directory opens, matches its description and actual inventory; correct all omitted/stale destinations; zero unverified advertised case paths. |
| U07.A2 | Advertised counts derive from verified inventory or are reconciled to the true count; no unsupported historical 50+/200+ numbers retained. Record inventory denominator/categories. |
| U07.A3 | Every retained real quantitative outcome/correlation/benefit claim cites supporting credible evidence with proper qualifications, or is removed/rephrased as a clearly illustrative assumption with no real-world performance assertion. Review claims individually; do not fabricate sources/measurements/cases. |
| U07.A4 | All illustrative/synthetic scenarios explicitly labeled, assumptions clear and PM purpose demonstrated; preserve functioning fictional Lean Startup walkthrough and verify relevant paths/steps. |

## P1 — U08 installable supported template generator CLI
**Sources:** tools/template-generator-cli README/package.json/package-lock.json/CI; tooling backlog. Node >=16 inconsistent with locked dependency engines incl. ora >=22, node-cron >=20, express >=18.
**Implementation:** Reconcile minimum supported runtime from current locked dependency engines and actual tested runtime matrix. Keep secure dependencies; clarify real capabilities, withdrawn AI vs supported heuristics; remove/substantiate unsupported savings.

| Assertion | Objective pass condition and required test |
|---|---|
| U08.A1 | README, package engines, actual lockfiles, CI matrix and support policy agree on current compatible Node runtimes; derive from engine requirements and validated behavior, not arbitrary downgrade. Record supported versions and rationale. |
| U08.A2 | Fresh reproducible locked install succeeds on EACH advertised supported runtime; record exact runtime/tool/dependency versions, clean environment, command/exit status. No disabled engine/security checks or weakened protections. |
| U08.A3 | Representative CLI commands, help, error handling and relevant prerequisite workflow tested on EACH declared supported runtime following docs; actual output/exit checks pass. Record results, not just lint. |
| U08.A4 | Public capabilities and AI/heuristic distinction match executable behavior; 70% claimed savings supported by credible measured evidence or removed. Offline workflows use no provider credential unless clearly required for the actual optional online workflow; no new known vulnerable dependency introduced. |

## P2 — U09 inaccurate legacy navigation
**Sources:** NAVIGATION_GUIDE.md, REPOSITORY_STATUS.md, docs/index.md and legacy migration docs; #69/#1817. Do not delete maintained resources or historical records merely to declutter root.
**Implementation:** Replace inaccurate statements that populated lifecycle/role/industry directories are empty or should be avoided, consolidate user-facing guidance, archive/mark older maintainer history with tested current pointers.

| Assertion | Objective pass condition and required test |
|---|---|
| U09.A1 | Assess legacy navigation/status/docs-index claims against current tree and maintained content; factual statements accurately reflect current areas and no obsolete advice is promoted. |
| U09.A2 | One clear beginner route and coherent six-domain navigation, appropriate archive/redirect for old guidance; actual promoted paths and destinations exist and are semantically correct. |
| U09.A3 | Test old promoted URLs/anchors and replacement canonical destinations in source and built routing, with zero broken designated compatibility routes. |
| U09.A4 | Useful historical material/links preserved, conflicting duplicated guidance and inaccurate root-facing directions resolved; no unrelated deletion, verified in resulting diff and rendered navigation. |

## P2 — U10 usable first-time PM starter kit
**Sources:** quick-start-kits/README.md, first-time-pm-starter kit README and contents, getting-started selector; #284.
**Implementation:** Match promises to actual contents, accurate variant/dependency labels, real bundle only if delivered (otherwise Open kit); separate draft time from independent sponsor approval, no unrealistic unsupported time savings.

| Assertion | Objective pass condition and required test |
|---|---|
| U10.A1 | Inventory actual kit and advertised files (charter, status, risk and others promised), every advertised path opens and content matches the promise; reconcile list and guidance. |
| U10.A2 | If a bundle/download is advertised, verify real downloadable bytes and exact intended manifest contents/openability; if only a folder exists, label accurately as Open kit, not download. Test actual user action. |
| U10.A3 | Beginner vs advanced variants, prerequisites, actual template sequence, editable output and stakeholder/sponsor approval distinction are explicit; no unsupported five-minute approval or measured human time-saving claims. |
| U10.A4 | Execute scripted first-time journey from root README to kit, producing three of three usable/editable fictional draft artifacts (charter, weekly status and risk register). Verify contents against required fields, actual files and output; distinguish scripted test from human trials. |

## P2 — U11 coherent instructions and template fields/examples
**Sources:** canonical risk register, quick-start-kits/first-time-pm-starter/risk-register-simple.md L41–42 at audit, representative charter/status artifacts.
**Implementation:** Fit required instructions to actual fields, fix starter risk response examples, maintain lightweight vs advanced variants, traceability and relevant content. Avoid unnecessary complexity.

| Assertion | Objective pass condition and required test |
|---|---|
| U11.A1 | Canonical risk trigger, contingency and residual exposure requirements have usable dedicated fields or explicit usable mapping to actual provided fields; demonstrate recorded meaningful values in complete sample. |
| U11.A2 | Starter risk sample response labels align with their definitions: testing/rework belongs to active mitigation, contingency planning is not transfer absent responsibility/risk shift. Correct all known inconsistent rows and verify examples. |
| U11.A3 | Independently review complete fictional filled risk, charter and status artifacts; all required fields can be completed using provided templates, fields/examples/terminology/traceability are coherent and intended use is practical. |
| U11.A4 | Add targeted regression/validation checks against known missing-field and misclassification defects; pass on actual integration state. Preserve unrelated records/content/formatting and functional variants. |

## P2 — U12 tested Office export and local transcript tooling
**Sources:** docs/exporting-templates.md; actual scripts incl. generate-template-index.js as observed; tools/requirements-structuring-cli README and actual local transcript commands. Incorrect Pandoc CSV guidance and obsolete underscore filename; no-key transcript prerequisite mismatch.
**Implementation:** Correct paths/commands, provide genuinely tested editable Office/table export workflow with accurate limitations and target applications. Distinguish online requirements from offline transcript; verify no provider key/remote dependency in local path.

| Assertion | Objective pass condition and required test |
|---|---|
| U12.A1 | Documented conversion commands and script paths exist and run in fresh supported environment on representative actual artifacts; correct invalid Pandoc CSV claim/underscored script reference; record commands/versions/results. |
| U12.A2 | Representative resulting editable documents/tables actually open in identified compatible target application/format; expected headings, fields and table data preserve usability/editability and documented fidelity. For unsupported advertised format, prove limitation, correct documentation and verify a usable tested alternative; don't pass with no tested editable workflow. |
| U12.A3 | Requirements CLI and related prerequisites clearly separate local transcript-only flow from online/provider-key features; docs reproduce actual commands and provide no-key local instructions. |
| U12.A4 | In fresh supported environment run representative offline local transcript command with synthetic nonsensitive fixture and no provider credentials; verify actual usable resulting output and absence of provider dependency/remote call for that flow. Test actual workflow, not assumed availability. |

# 6. BACKLOG, EXECUTION ARTIFACTS AND TRACEABILITY

Use existing open tickets first; verify current status, body, scope, project and labels before updating. Identified: #1817 broken link health, #323 discovery/catalog, #69 navigation/accessibility, #284 starter onboarding. Find release governance/security, example/content, CLI, template and export issues for remaining findings. If no existing suitable ticket, create narrow scoped appropriately labeled backlog issue; do not duplicate tickets, alter existing historical commitments or indiscriminately create one ticket per assertion. Link to master, exact U/A IDs, priority, expected test criteria, branch/PR, integration and evidence. Existing ticket's own Done definition cannot replace this contract.

At start, perform focused reproducible baseline measurements for each U, using actual current code/paths, site and exact Git SHA. Maintain source-linked correction map. Implementation scope may include necessary tests/generators/UI/docs/schema/tooling changes and in-scope regressions only. If existing build/security failures block a required check, accurately distinguish intentionally introduced failures, preexisting defects, and remediation-related changes; address genuine blockers safely rather than weaken gates or quietly mark done. Do not spend time on investigation unrelated to resolving findings. Do not require new features beyond remediation. Preserve originals, history, documentation, accessible functionality, formatting/formulas where applicable, stable URLs and data; no broad deletion or rewrite as workaround.

PR slices shall include explicit U/A IDs, HEAD/base SHAs, focused change summary, reproducible targeted check results, before/after measured evidence, security considerations, residual dependencies and downstream tests. Reuse existing repository scripts/test frameworks and can add missing regression checks. Never delete/skip a valid test, suppress legitimate scan finding, lower test or security thresholds, alter a denominator to create a pass, use unsafe rendering or unsafe dependency downgrade. Required review/CI gates, including independent review of security-sensitive changes, must pass before merge. No force-push to shared/protected branches, disable branch protections/CI/auto-closure, expose credentials, bypass TLS/scanners, or write directly to protected main. Respect release and security recovery gates. Merge authorized qualified changes using existing repository policy, not arbitrary schedule or repeated supervision. On new main commits, assess/rebase carefully, preserve others' work, rerun affected assertions and required CI. Run final integrated tests on ACTUAL integrated main SHA, not an obsolete branch or mocked preview.

# 7. MANDATORY VERIFICATION PROCEDURE

Execute real checks and save evidence. Use existing repository commands discovered from manifests, workflows and docs; do not invent a command or report a fictitious tool run. Record exact command/version/environment, exit status, tested hash, timestamps, specimen inputs, expected/actual values and evidence links. Test failures are defects to fix, not report-only outcomes. For site/UI, use actual built app with production base path AND actual authorized deployed website when available; assertions on mocked/stub data alone cannot qualify. For conversion/CLI, test fresh install and output in an identified supported app/runtime. For security, baseline currently open relevant known findings, compare attributable deltas and preserve ongoing remediation (do not broaden this initiative into unrelated incident investigation or claim the incident is solved). Run dependency/lockfile validation, existing security checks, targeted negative rendering fixtures and required CI. Independently review security-sensitive changes. Zero introduced known security regressions required.

Use this predetermined cross-journey regression suite; repeat on final integration state and verify appropriate production-facing elements on actual deployed ref:
- J01: root→beginner/experienced→select→open correct files; zero missing link/anchor destinations; redirect and legacy compatibility.
- J02: actual canonical manifest/index/catalog/deployment identity sets/counts; zero bad descriptions; methodology/domain/task/complexity facets, Universal inclusion, clear/filter/empty/error; five exact search queries from U02.A4, top-three intended artifacts; simple/canonical risk register positions one/two; actual evidence.
- J03: responsive and keyboard browse→detail→related→return; raw source, original-byte download, version history, safe rendering, direct link, back/forward, preserved state/focus; legitimate and malicious fixture tests.
- J04: keyboard favorite add/list/remove/return, persisted after refresh, empty/populated/error, accessibility and responsive checks.
- J05: beginner first-time charter/status/risk usable editable draft artifacts; field mapping, variant definitions, fictional labels, source claims; every advertised example resolves.
- J06: clean locked CLI installs and real workflow/help/errors on EACH declared runtime; actual supported editable Office conversion/alternative and target application verification; no-provider-key local transcript output (synthetic input).
- J07: reconcile approved supported version, published tag, actual release/deployment SHA and public status, evaluate authoritative security gates, verify production changes/paths after authorized deployment. Do not misrepresent release publication as qualification; owner authorization prerequisite remains explicit.

Do not claim human participant tests or human time savings, assistive-tech certification or comprehensive WCAG compliance from scripted or emulated tests. Record actual test modality; follow specific U05.A4 conditional branch if genuine AT access unavailable. Document actual external link and Office/runtime limitations without pretending defects passed. Confirm the corrective alternative genuinely satisfies the usability outcome; unsupported features must not be advertised. Never classify inability to access actual target or execute required check as a PASS.

# 8. ELEVEN FIXED PROGRAM-LEVEL GATES (ADDITIONAL TO THE 48 ASSERTIONS)

Run independent final completeness audit against this exact contract, not a self-created subset. G01–G10 may be evaluated in parallel except real dependencies; G11 is final durable closure verification (see sequenced rule). Every gate requires PASS evidence; if a criterion or gate fails add a corrective action and repeat the execution loop. No scoring, averaging or arbitrary pass threshold. Every PASS must remain current on relevant final integration/deployment refs.

| Gate | Required pass evidence |
|---|---|
| G01 — Scope coverage | All exact 12 U-IDs plus 48 exact assertions present; 48/48 individually PASS; all twelve verified DONE based on evidence, no unresolved in-scope corrective actions, no altered or missing original criterion. Reconcile audit coverage and actual changed files/issue/PR/commit map. |
| G02 — Links and onboarding paths | J01 passes and U01/U09/U10 paths and anchors independently verified on relevant final state; 0 broken designated local destinations, all relevant historical failures accounted for, CI path+anchor negative fixture fails as designed. Actual docs and deployed routes agree. |
| G03 — Canonical inventory and metadata | J02 independently verifies exact canonical ID/path parity 100%; zero invalid descriptions, duplicate IDs, mismatched counts/invalid paths; generator deterministic and drift check passes. Actual site shows correct data. |
| G04 — Discovery | 5/5 predefined golden queries yield intended artifact top 3; correct risk register rankings, source links, variants; meaningful taxonomy and filter combinations/reset/empty/loading/error behavior verified on actual interface. No aggregate/list-length proxy. |
| G05 — Preview/navigation/accessibility | J03 and J04 actual desktop/mobile and keyboard flows, rendered secure content/download/source/history, focus and state preservation, Favorites persistence/semantics/accessibility pass. No serious/critical affected-path accessibility violations; independent security/AT modalities accurately recorded. |
| G06 — Starter/templates/examples | J05 3/3 usable fictional starter drafts; required field/examples consistent, advertised kit and example paths/content verified, supported evidence or labeled illustrative claims only, actual bundle/journey correct. |
| G07 — Tooling and export | J06 on every supported runtime with exact clean install and execution evidence; editable supported Office workflow/verified alternative opens, data editable; no-key local transcript success on actual fixture without provider dependency. |
| G08 — Security | Secure preview adverse fixtures and legitimate behavior pass, required code scanning/dependency/security checks and independent review passed, no new known findings/regression attributable to work; preserve prior security incident remedies and policy. No suppression/bypass. |
| G09 — Actual integration | All scoped fixes safely merged/integrated under authorized repository rules into final actual main ref, required independent reviews, required CI/build/tests pass on applicable final integrated candidate, rerun final suite after relevant drift. Branch-only or pending PR is not PASS. |
| G10 — Public result and authority | Approved supported/release status and public metadata truthful, release/deployment provenance verified and actual deployed public repo and website reflect corrected flows. Authorized production verification includes public-facing J01–J05 and version-related J07 plus documentation consistency. If deployment approval/access unavailable, G10 remains BLOCKED/NOT_RUN; no unilateral promotion. |
| G11 — Durable final evidence and closure | After G01–G10 PASS, verify cumulative full-contract/ledger checkpoint, every current required evidence link/ref, no pending/outstanding issue or assertion. Write/read back final acceptance-ready checkpoint; only then close verified accepted linked issues and master control issue under authorized policy, verify actual closure, and append/read back final closure evidence/checkpoint. Only this confirmed step marks G11 PASS. An unclosable/unverifiable master remains incomplete. No self-referential prerequirement to close before acceptance-ready gate. |

G01 is evaluated on the 48 assertions/findings, not on G02–G11 to avoid recursive logic. G11 does not require its own prior PASS; the pre-close checkpoint proves G01–G10 and all fixed assertions with zero unresolved corrective actions. Close only after that verification; after close verify actual state and save final evidence to the durable record (a comment or permitted durable equivalent; history retained). If closure fails, recover and retry safely/record blocker; no premature success. If new evidence invalidates any gate before closure, reopen affected scope and ledger, fix, revalidate. Only after all G01–G11 and full predicate true report SUCCESS and stop execution. If a concurrent change invalidates the verified release/integration evidence before handoff, revalidate affected checks.

# 9. REQUIRED HANDOFF AND STOP RULE

When all criteria pass, provide one concise decision-ready final handoff with exact control record URL, contract revision/hash, final verified checkpoint URL, final actual main/integration/public deployment SHA and supported release status. Include:
1. Explicit SUCCESS — GLOBAL_SUCCESS VERIFIED; 12/12 findings, 48/48 assertions, 11/11 gates, zero outstanding corrective actions, all integration/security/public gates verified; no unsupported closure.
2. Fixed U01–U12 matrix (priority, issue/PR/merged commit, exact four PASS assertion evidence links/results, production applicability), G01–G11 evidence and before/after denominators for link and anchor failures, title-only descriptions, canonical parity, golden searches, accessibility and journey results, runtime/CLI/export/release consistency. Explain changed denominators using current verified source, never conceal defects. Record actual deployed proof.
3. Source changes, regression tests, actual commands/exit outputs/CI/review/security evidence, scope limitations (including genuine human/AT testing not performed as applicable); no new known security defects attributable. Link artifact evidence, not redundant narrative.
4. Actual execution time, measured concurrency and any genuine exceptions, avoidable idle where measurable, unnecessary user interventions and rework; mark unknown, no invented numbers. Record all status/history and closure verification.

NON-SUCCESS: INCOMPLETE—RESUME REQUIRED (platform interruption), INCOMPLETE—BLOCKED (only genuine dependencies, after exhausting all independent executable work), or CANCELLED (explicit owner cessation). Never label these as SUCCESS, DONE, finished remediation, approved release, or a reason to abandon remaining scope. Include verified portable resume packet from Section 4, exact counts of PASS/FAIL/NOT_RUN/WAITING/BLOCKED/STALE and list of incomplete U/A/G IDs, actual next actions, owners, alternatives tried and required authorization/evidence. Distinguish implemented-but-unmerged, integrated-but-not-deployed and deployed-but-unverified. Keep coordination issue open and close only individually accepted issues under policy. A pending asynchronous result alone is NOT a reason to stop while other authorized work remains. When prerequisites become available, resume the same complete contract, not the last visible subset.

START NOW. Find or establish the master control record, persist the full contract and initial/resumed durable checkpoint, reconcile actual current main and existing issues, activate all four lanes and begin independently executable P1 implementation. Maintain the full acceptance ledger, execute ALL remaining requirements and fix regressions, qualify/integrate under existing authority, verify actual public behavior, close only against the fixed global gate. No planning-only response, intermediate milestone stop, arbitrary criterion substitution or partial success. The successful termination condition is GLOBAL_SUCCESS and nothing less.
