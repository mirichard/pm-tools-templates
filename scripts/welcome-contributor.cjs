'use strict';

const marker = '<!-- welcome-new-contributor -->';
const greeting = {
  issue: '👋 Welcome to the PM Tools & Templates community',
  pr: '🎉 Welcome to the PM Tools & Templates community',
};

async function pullNumber(github, repo, run) {
  if (run.event !== 'pull_request' || run.path !== '.github/workflows/ci.yml' ||
      run.repository.full_name !== `${repo.owner}/${repo.repo}` || !run.head_repository?.owner?.login) return null;
  // GitHub can return an empty pull_requests array, including for fork runs.
  const associated = new Set(run.pull_requests.map(pr => pr.number));
  const candidates = await github.paginate(github.rest.pulls.list, {
    ...repo, state: 'all', head: `${run.head_repository.owner.login}:${run.head_branch}`, per_page: 100,
  });
  const matches = candidates.filter(pr => pr.base.repo.id === run.repository.id &&
    pr.head.repo?.id === run.head_repository.id && pr.head.ref === run.head_branch &&
    pr.head.sha === run.head_sha && (!associated.size || associated.has(pr.number)));
  return matches.length === 1 ? matches[0].number : null;
}

async function welcome(github, repo, number, kind) {
  const target = {...repo, issue_number: number};
  const api = github.rest.issues;
  const {data: item} = await api.get(target);
  if (item.state !== 'open' || item.user?.type !== 'User' || Boolean(item.pull_request) !== (kind === 'pr') ||
      item.labels.some(label => label.name === 'security')) return 'Skipped closed, automated, security, or mismatched item.';

  // The issues API filters by creator and includes both issues and PRs.
  const history = {...repo, creator: item.user.login, state: 'all', sort: 'created', direction: 'asc', per_page: 100};
  let found = false;
  for await (const {data} of github.paginate.iterator(api.listForRepo, history)) {
    const first = data.find(entry => entry.user?.id === item.user.id && Boolean(entry.pull_request) === (kind === 'pr'));
    if (first) {
      if (first.number !== number) return 'Contributor has an earlier item of this kind.';
      found = true;
      break;
    }
  }
  if (!found) return 'Could not verify first contribution.';
  for await (const {data} of github.paginate.iterator(api.listComments, {...target, per_page: 100})) {
    if (data.some(comment => comment.user?.login === 'github-actions[bot]' &&
      (comment.body?.startsWith(marker) || comment.body?.startsWith(greeting[kind])))) return 'Already welcomed.';
  }
  const body = [marker, greeting[kind] + '!',
    kind === 'pr' ? 'Thank you for opening your first pull request.' : 'Thank you for opening your first issue.',
    '[Contributing guide](https://github.com/mirichard/pm-tools-templates/blob/main/CONTRIBUTING.md) · ' +
    '[Community discussions](https://github.com/mirichard/pm-tools-templates/discussions)'].join('\n\n');
  await api.createComment({...target, body});
  return 'Posted first-contribution welcome.';
}

module.exports = {pullNumber, welcome};
