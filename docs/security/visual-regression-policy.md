# Visual regression dispatch policy

**Visual Regression Testing** still runs automatically on qualifying pull
requests and on its existing schedule. Its manual dispatch no longer accepts
unreviewed parameters.

The selectable scope, resolution and threshold are tracked in
`.github/visual-regression-policy.json`. Update the policy by a reviewed
commit before dispatching a differently configured full run:

- `test_scope`: comprehensive, templates-only, docs-only, themes-only,
  critical-only or custom.
- `test_resolution`: standard, mobile-only, desktop-only,
  high-resolution or all-resolutions.
- `diff_threshold`: decimal percentage **string** between 0 and 100.
- `custom_paths`: nonempty exact paths from the normal discovery set when
  scope is custom. Unmatched paths or empty full-run targets fail rather than
  reporting a successful but empty test.

The policy defaults remain comprehensive, standard and 2%. A pull request
uses the normal fixed scope/resolution/threshold regardless of changes in
this policy, then selects changed visual targets compared with its base.
Full runs use the policy from their checked-out revision. Discovery records
the effective policy and the exact test matrix, and dispatches the actual
Playwright capture jobs from that matrix (including each required side).
Comparison requires every
matrix capture and manifest, detects unexpected capture sets, and fails on
incomplete evidence. The report records that same effective scope,
resolution and threshold.

The comparison gate reports visual changes for review rather than rejecting
intentional design changes; missing or damaged capture evidence still fails.
