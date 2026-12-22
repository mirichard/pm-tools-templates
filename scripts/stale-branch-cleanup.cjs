'use strict';

// Shared preview/live branch policy; callers supply their separately scoped token.
async function cleanupStaleBranches({ github, core, context, env = process.env }) {
  const { owner, repo } = context.repo;
  const dryRun = env.DRY_RUN !== 'false';
  if (!dryRun && (env.LIVE_CLEANUP_AUTHORIZED !== 'true' ||
      !['workflow_dispatch', 'schedule'].includes(context.eventName))) {
    throw new Error('Live branch cleanup is not authorized for this job or event.');
  }
  const requestedMax = env.MAX_DELETIONS ?? String(require('../.github/stale-branch-cleanup-policy.json').maxDeletions);
  if (!/^(?:0|[1-9][0-9]{0,3})$/.test(requestedMax) || Number(requestedMax) > 1000) {
    throw new Error('Maximum deletions must be an integer from 0 through 1000.');
  }
  const maxDeletions = Number(requestedMax);
  const DAY = 86400000;
  const AUTO_MAX_AGE_DAYS = 30;     // auto/* generated branches
  const MERGED_MAX_AGE_DAYS = 14;   // fully merged branches
  const UNMERGED_REPORT_DAYS = 180; // reported only, never deleted
  const now = Date.now();

  const { data: repoInfo } = await github.rest.repos.get({ owner, repo });
  const defaultBranch = repoInfo.default_branch;
  if (!dryRun && (typeof defaultBranch !== 'string' || !defaultBranch ||
      context.ref !== `refs/heads/${defaultBranch}`)) {
    throw new Error('Live branch cleanup must run on the current default branch.');
  }
  const protectedNames = new Set([defaultBranch, 'main', 'develop', 'staging', 'vnext']);
  const protectedPrefixes = ['preserve/', 'research/'];

  // All branches with last commit date (GraphQL, paginated).
  const branches = [];
  let cursor = null;
  do {
    const res = await github.graphql(
      `query($owner:String!,$repo:String!,$cursor:String){
        repository(owner:$owner,name:$repo){
          refs(refPrefix:"refs/heads/",first:100,after:$cursor){
            pageInfo{hasNextPage endCursor}
            nodes{name target{... on Commit{oid committedDate}}}
          }
        }
      }`, { owner, repo, cursor });
    const refs = res.repository.refs;
    for (const n of refs.nodes) {
      if (n.target) branches.push({ name: n.name, sha: n.target.oid, date: new Date(n.target.committedDate) });
    }
    cursor = refs.pageInfo.hasNextPage ? refs.pageInfo.endCursor : null;
  } while (cursor);

  // Branches that are the head of an open same-repo PR are never touched.
  const openPrs = await github.paginate(github.rest.pulls.list, { owner, repo, state: 'open', per_page: 100 });
  const openHeads = new Set(
    openPrs.filter(p => p.head.repo && p.head.repo.full_name === `${owner}/${repo}`).map(p => p.head.ref));

  const toDelete = [];
  const unmergedStale = [];
  const skipped = { protectedBranch: 0, openPr: 0, tooYoung: 0 };
  branches.sort((a, b) => a.date - b.date);
  for (const b of branches) {
    const ageDays = Math.floor((now - b.date.getTime()) / DAY);
    if (protectedNames.has(b.name) || protectedPrefixes.some(p => b.name.startsWith(p))) { skipped.protectedBranch++; continue; }
    if (openHeads.has(b.name)) { skipped.openPr++; continue; }
    if (b.name.startsWith('auto/') && ageDays > AUTO_MAX_AGE_DAYS) {
      toDelete.push({ ...b, ageDays, reason: `auto/* older than ${AUTO_MAX_AGE_DAYS} days` });
      continue;
    }
    if (ageDays > MERGED_MAX_AGE_DAYS) {
      let ahead = null;
      try {
        const cmp = await github.rest.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${defaultBranch}...${b.sha}` });
        ahead = cmp.data.ahead_by;
      } catch (error) {
        core.warning(`Could not compare ${b.name}: ${error.message}; leaving it alone.`);
      }
      if (ahead === 0) {
        toDelete.push({ ...b, ageDays, reason: `fully merged into ${defaultBranch}, older than ${MERGED_MAX_AGE_DAYS} days` });
        continue;
      }
      if (ahead !== null && ageDays > UNMERGED_REPORT_DAYS) unmergedStale.push({ ...b, ageDays, ahead });
      continue;
    }
    skipped.tooYoung++;
  }

  const batch = toDelete.slice(0, maxDeletions);
  const deferred = toDelete.length - batch.length;
  const deleted = [];
  const failed = [];
  if (!dryRun) {
    for (const b of batch) {
      try {
        // The initial list may be stale. Recheck the current SHA and
        // protection immediately before any destructive operation.
        const { data: current } = await github.rest.repos.getBranch({ owner, repo, branch: b.name });
        if (current.protected || current.commit.sha !== b.sha) {
          core.warning(`Branch ${b.name} changed or became protected; leaving it alone.`);
          continue;
        }
        const { data: open } = await github.rest.pulls.list({
          owner, repo, state: 'open', head: `${owner}:${b.name}`, per_page: 1
        });
        if (open.length) {
          core.warning(`Branch ${b.name} now has an open PR; leaving it alone.`);
          continue;
        }
        await github.rest.git.deleteRef({ owner, repo, ref: `heads/${b.name}` });
        deleted.push(b);
      } catch (error) {
        failed.push({ ...b, error: error.message });
      }
    }
  }

  const mode = dryRun ? 'DRY RUN (nothing deleted)' : 'LIVE';
  const lines = (items, fmt) => items.map(fmt).join('\n');
  core.summary
    .addHeading(`Stale branch cleanup: ${mode}`, 2)
    .addRaw(`Total branches: ${branches.length}. Candidates: ${toDelete.length}. ` +
      `This run ${dryRun ? 'would delete' : 'deleted'}: ${dryRun ? batch.length : deleted.length} ` +
      `(cap ${maxDeletions}, deferred ${deferred}). Failed: ${failed.length}. ` +
      `Skipped: ${skipped.protectedBranch} protected, ${skipped.openPr} with open PR, ${skipped.tooYoung} too young.\n\n`)
    .addHeading(dryRun ? 'Would delete (name, last commit SHA, age, reason)' : 'Deleted (name, last commit SHA, age, reason)', 3)
    .addCodeBlock(lines(dryRun ? batch : deleted, b => `${b.name}  ${b.sha}  ${b.ageDays}d  ${b.reason}`) || '(none)', 'text')
    .addHeading(`Unmerged and older than ${UNMERGED_REPORT_DAYS} days (report only, never deleted)`, 3)
    .addCodeBlock(lines(unmergedStale, b => `${b.name}  ${b.sha}  ${b.ageDays}d  ahead of ${defaultBranch} by ${b.ahead}`) || '(none)', 'text');
  if (failed.length) {
    core.summary.addHeading('Failed deletions', 3)
      .addCodeBlock(lines(failed, b => `${b.name}: ${b.error}`), 'text');
  }
  await core.summary.write();

  core.info(`${mode}: candidates=${toDelete.length}, batch=${batch.length}, deleted=${deleted.length}, failed=${failed.length}, unmergedStale=${unmergedStale.length}`);
  if (failed.length) core.setFailed(`${failed.length} branch deletions failed; see job summary.`);
}

module.exports = { cleanupStaleBranches };
