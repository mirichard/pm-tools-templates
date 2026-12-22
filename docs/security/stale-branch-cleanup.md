# Stale branch cleanup: safe dispatch modes

- **Stale Branch Cleanup**: a manual dispatch always previews eligible branches.
  The scheduled Monday run is also a preview unless the repository administrator
  has explicitly enabled the existing `STALE_BRANCH_CLEANUP_LIVE` policy.
- **Stale Branch Cleanup (Apply changes)**: the distinct manual execution entry.
  Run this only on the current default branch after reviewing the preview.
- The default per-run cap is **100**. Set any cap from 0 through 1000 in the
  versioned `.github/stale-branch-cleanup-policy.json` policy via a reviewed
  commit. The previous unreviewed per-dispatch cap is deliberately removed;
  the selected cap is now attributable to the exact workflow revision. The shared script still rejects invalid
  caps and preserves its zero-cap, protection, open-PR, and SHA rechecks.

A preview has no branch-deletion permissions. The live jobs must pass a
read-only authorization step comparing the actual default branch exactly, and
the shared cleanup logic repeats that check immediately before evaluating
deletions. Every deletion records the branch name and SHA in its job summary.
An authorized maintainer can recover a deleted ref using its recorded SHA:

```sh
git push origin <sha>:refs/heads/<name>
```
