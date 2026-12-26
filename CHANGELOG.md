# Changelog

Published releases and historical tags use several numbering schemes. See [release numbering and history](docs/release-versioning.md) for their scope and chronology; component versions are independent of repository versions. Earlier dated entries below are retained as historical change records.

<!-- supported-release -->
Published and supported for the accepted scope: [v2.5.1 — Security, usability and reliability maintenance](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1) at `cfaf7e5289a905d0b81e30071ac18382cd06aa50`. Scope: unified search, guided Project Charter and local transcript requirements (unchanged feature scope); security, usability and reliability maintenance. [Acceptance](https://github.com/mirichard/pm-tools-templates/issues/1564) · [Security remediation record](https://github.com/mirichard/pm-tools-templates/issues/1861). The website identifies its own build separately. Next draft target: v2.6.0.
<!-- /supported-release -->

## v2.5.1 — 12/26/2026

- Consolidated [security and dependency corrections](https://github.com/mirichard/pm-tools-templates/issues/1861), including [explicit provider-transmission approval and credential boundaries](https://github.com/mirichard/pm-tools-templates/issues/1893).
- Improved public template discovery, navigation, previews, editable drafts, exports, planning guidance and automation reliability.
- Accepted feature scope remains unchanged. The analytics starter kit and deferred stakeholder analysis are not included.
- Release commit: `cfaf7e5289a905d0b81e30071ac18382cd06aa50`; published at 14:58:43 UTC. [Release notes and validation limitations](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1) · [Announcement](https://github.com/mirichard/pm-tools-templates/discussions/1929).

## v2.5.0 — 12/21/2026

- Delivered unified search, guided Charter drafting and reviewed local transcript export. Stakeholder analysis was deferred.

## v2.4.0 — 10/30/2026

- Published browser customization/draft recovery, Design Thinking and Lean Startup kit improvements, and the accepted community contribution/feedback journeys.
- Intake supports already-sanitized files and text only. Restricted-original handling is explicitly deferred to #1546; the completed #1482 walkthrough remains accepted.
- Includes dependency/security fixes, stronger delivery checks, reporting repairs, and isolated Dependabot maintenance with recovered roadmap synchronization.
- Release commit: `b82b8eef56ba304ceb54a2fc340de0168f3ebbb3`. [Release notes and downloads](https://github.com/mirichard/pm-tools-templates/releases/tag/v2.4.0) · [Acceptance and verification](https://github.com/mirichard/pm-tools-templates/issues/1393).
- AI insights remains withdrawn/unsupported; the existing narrow development-dependency exception and documented coverage gaps remain disclosed in the release notes.

## v2.3.0 (originally vNext) — 09/21/2026

- Numeric identity assigned during the 09/24/2026 version reconciliation; the release workflow preserves the original snapshot and publication date.
- Published the Value Delivery System Upgrade: benefits and value guidance, six performance domains, context-sensitive template selection, principles and applicability guidance, adaptive governance, and product/continuous-delivery practices.
- Established the canonical migration baseline with legacy-path compatibility through vNext and at least the next major release.
- Release commit: `febdf847cd8842fd3929973360b14d27b4513b81`. See the [published notes](https://github.com/mirichard/pm-tools-templates/releases/tag/vNext) and [acceptance evidence](https://github.com/mirichard/pm-tools-templates/issues/1266#issuecomment-5755321786) for validation and limitations.

## Requirements CLI v1.2.0 — 09/18/2026

Separately released component: nonfunctional-requirement generation, quality-attribute mapping, acceptance-criteria scaffolding, human-review gates, and classification evaluation. See the [release notes](https://github.com/mirichard/pm-tools-templates/releases/tag/v1.2.0-requirements-cli) and [component changelog](tools/requirements-structuring-cli/CHANGELOG.md).

## 2025-09-02

### Security Update

- **SECURITY FIX**: Resolved CVE-2025-54798 in `tmp` dependency across all affected directories
  - Updated `tmp` version from `^0.2.3` to `^0.2.4` in package.json overrides:
    - `site/package.json` (corrected from vulnerable ^0.2.3)
    - `tools/template-generator-cli/package.json` (new override)
    - `integrations/asana/package.json` (new override)
    - `PM Tools Templates - Q3 2025 Delivery Cycle/Implementation/template-selector/backend/package.json` (new override)
  - Addressed all remaining GitHub security alerts for tmp package vulnerabilities
  - Verified comprehensive resolution with npm audit showing 0 vulnerabilities across all directories
  - Updated SECURITY_REMEDIATION_REPORT.md with complete fix details

## 2025-08-19

Summary: Program Manager Toolkit expansion (Issues #41, #42)

- Added program manager subfolders and starter templates:
  - role-based-toolkits/program-manager/program-planning/
  - role-based-toolkits/program-manager/portfolio-management/
  - role-based-toolkits/program-manager/governance-framework/
  - role-based-toolkits/program-manager/risk-management/
  - role-based-toolkits/program-manager/communications/
  - role-based-toolkits/program-manager/stakeholder-management/
- Seeded initial templates (PMP, roadmap, PWBS, resource plan; portfolio kanban, prioritization model, value tracking, governance cadence; governance and quality; risk register/plan/dependency matrix/escalation; comms framework; stakeholder management docs).
- Updated role-based-toolkits/program-manager/README.md to link new sections.

- Added Program Manager subfolders and templates for Issues #42–#46 (portfolio-management, benefits-realization, program-lifecycle, methodology-variants, and integration communication docs).

Validation and Governance
- Ran link and path checks locally (to be confirmed by CI).
- Changes align with Traditional, Agile-at-Scale, and Hybrid guidance.

### Docs/UX Improvements (2025-08-19)

Completed five enhancements to improve documentation accessibility and user experience:

- **Examples Library (#70)**: Created comprehensive Examples & Sample Artifacts Library with curated links and navigation structure.
- **Contributor Visibility (#71)**: Enhanced contributor guidance with prominent README CTAs and GitHub issue template contact links.
- **CLI Documentation (#72)**: Added complete CLI usage guide covering installation, commands, examples, and safety guidelines.
- **Reorg Transparency (#73)**: Established reorganization status documentation with milestone tracking and progress communication.
- **AI Insights Strategy (#74)**: Developed exploratory monetization strategy framework for AI-powered insights platform.

All changes merged via PRs #480-484 with full CI validation.

## 2025-08-08

Consolidation of canonical path migration and CI/workflow fixes.

Highlights:
- Adopted canonical_path across templates and introduced canonical/alternate path validation script.
- Regenerated TEMPLATE_INDEX.md from templates/templates.json; removed non-canonical duplicates.
- Added simple Template Selector CLI and usage docs.
- Introduced preview-a11y-perf job and enhanced docs link/anchor checks.
- Fixed Integration OAuth Check and related workflows; made certain doc/security checks non-blocking on PRs.
- Added accessibility checklist and clarified template format availability.

CI/Quality:
- Updated CI to Node 20; hardened npm install steps.
- Enabled CodeQL, Semgrep, visual regression tests, and artifact lifecycle fixes.

Breaking/Behavioral changes:
- Prefer canonical templates/ paths; role-based-toolkits and lifecycle directories act as stubs.

All notable changes to this project will be documented in this file.

## 2025-08-08

Summary: Terminology alignment and canonical link updates

- Align user-facing terminology from proprietary frameworks to "Traditional" across primary documentation.
  - Updated templates/README.md, templates/hybrid/Hybrid/README.md, industry-specializations/README.md, templates/traditional/Traditional/README.md, methodology-frameworks/README.md, and examples/README.md.
  - Preserved legal/trademark statements and authoritative standards citations, and skipped generated site output.
- Updated README “Most Popular Templates” to use canonical paths under templates/ and role-based-toolkits.
- Began deduplication of TEMPLATE_INDEX.md by adding a canonicalization note and retargeting duplicate rows to canonical templates paths.
- Ran repository link checks for README files; no broken links detected.

Notes:
- Future work will continue consolidating duplicate index entries and normalizing naming conventions.
- See CONTRIBUTING.md (Terminology and Standards References) for guidance on terminology usage.
