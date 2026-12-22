# Artifact lifecycle: read-only preview and explicitly authorized cleanup

Run **Artifact Lifecycle Manager** to discover and plan candidates, produce a
storage optimization report, and inspect retention policy. This entry is
always read-only. It cannot receive an artifact-deletion token.

The previously editable dispatch controls are now reviewed revision policy in
`.github/artifact-lifecycle-policy.json`:

- `cleanup_type`: all, expired, large, or test (default: all).
- `retention_days`: integer from 1 to 3650 (default: 30), while the existing
  category-specific retention floors still apply.
- `storage_limit_gb`: positive finite value up to 1,000,000 (default: 5).

To change the controls, update the policy in a reviewed pull request. Both
preview and execution use that exact checked-out revision; do not rely on a
mutable per-dispatch override.

After reviewing the preview, an authorized maintainer can dispatch
**Artifact Lifecycle Manager (Apply changes)** on the current default branch.
Its reusable inventory workflow has read-only permissions, verifies the
actual default branch, and must produce complete read-only planning, storage
and retention evidence before any deletion-scoped job starts. The execution
job repeats the exact default-branch check and verifies that the same-run
plan matches the policy. Existing protections for incident, security, audit
and release evidence, inventory consistency checks, metadata revalidation,
and the maximum of 20 deletions per run are preserved.

Both entries publish their analysis and summary evidence. The live entry also
retains actual deletion results and explicitly fails on incomplete or failed
cleanup rather than reporting a successful empty operation.
