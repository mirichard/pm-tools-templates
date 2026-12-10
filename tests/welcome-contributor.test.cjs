'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {pullNumber, welcome} = require('../scripts/welcome-contributor.cjs');

const repo = {owner: 'example', repo: 'templates'};
const base = {id: 1, full_name: 'example/templates', owner: {login: 'example'}};
const fork = {id: 2, owner: {login: 'contributor'}};
const run = {event: 'pull_request', path: '.github/workflows/ci.yml', repository: base, head_repository: fork,
  head_branch: 'fix', head_sha: 'fixture-sha', pull_requests: []};
const pr = {number: 9, base: {repo: base}, head: {repo: fork, ref: 'fix', sha: run.head_sha}};
const item = {number: 9, state: 'open', user: {login: 'contributor', id: 123, type: 'User'}, labels: []};

function pullClient(candidates) {
  const list = Symbol('pulls.list');
  return {rest: {pulls: {list}}, paginate: async (method, args) => {
    assert.equal(method, list);
    assert.deepEqual(args, {...repo, state: 'all', head: 'contributor:fix', per_page: 100});
    return candidates;
  }};
}

test('resolves a fork using API metadata even with empty workflow association', async () => {
  assert.equal(await pullNumber(pullClient([pr]), repo, run), 9);
  const other = {...pr, number: 11};
  assert.equal(await pullNumber(pullClient([pr, other]), repo, run), null);
  assert.equal(await pullNumber(pullClient([pr, other]), repo, {...run, pull_requests: [{number: 11}]}), 11);
});

test('unrelated runs, repository, ref, SHA and inconsistent associations cannot select a target', async () => {
  for (const change of [{event: 'push'}, {path: 'other'}, {head_repository: null}, {repository: {...base, full_name: 'other/repo'}}]) {
    assert.equal(await pullNumber(null, repo, {...run, ...change}), null);
  }
  for (const wrong of [{...pr, base: {repo: fork}}, {...pr, head: {...pr.head, repo: base}},
    {...pr, head: {...pr.head, sha: 'stale'}}, {...pr, head: {...pr.head, ref: 'different'}}]) {
    assert.equal(await pullNumber(pullClient([wrong]), repo, run), null);
  }
  assert.equal(await pullNumber(pullClient([pr]), repo, {...run, pull_requests: [{number: 10}]}), null);
});

function client(current, history, comments = [[]]) {
  const writes = [];
  const api = {get: async () => ({data: current}), listForRepo: Symbol('history'), listComments: Symbol('comments'),
    createComment: async args => {writes.push(args); comments.at(-1).push({user: {login: 'github-actions[bot]'}, body: args.body});}};
  async function* iterator(method, args) {
    if (method === api.listForRepo) {
      assert.deepEqual(args, {...repo, creator: current.user.login, state: 'all', sort: 'created', direction: 'asc', per_page: 100});
      for (const data of history) yield {data};
    } else {
      assert.equal(method, api.listComments);
      assert.equal(args.issue_number, current.number);
      for (const data of comments) yield {data};
    }
  }
  return {rest: {issues: api}, paginate: {iterator}, writes};
}

test('first issue and first PR are independent, paginated and idempotent', async () => {
  for (const kind of ['issue', 'pr']) {
    const current = kind === 'issue' ? item : {...item, pull_request: {}};
    const otherKind = kind === 'issue' ? {...item, number: 1, pull_request: {}} : {...item, number: 1};
    const github = client(current, [[otherKind], [current]], [[{user: {login: 'other'}, body: '<!-- welcome-new-contributor -->'}]]);
    assert.match(await welcome(github, repo, 9, kind), /Posted/);
    assert.match(await welcome(github, repo, 9, kind), /Already/);
    assert.equal(github.writes.length, 1);
    assert.equal(github.writes[0].issue_number, 9);
    assert.doesNotMatch(github.writes[0].body, /days|@contributor/i);
  }
});

test('repeat, unverified, closed, bot, security and mismatched contributions receive no comment', async () => {
  for (const [current, history] of [[item, [[{...item, number: 1, state: 'closed'}, item]]], [item, [[]]],
    [{...item, state: 'closed'}, []], [{...item, user: {...item.user, type: 'Bot'}}, []],
    [{...item, labels: [{name: 'security'}]}, []], [{...item, pull_request: {}}, []]]) {
    const github = client(current, history);
    await welcome(github, repo, 9, 'issue');
    assert.deepEqual(github.writes, []);
  }
  const github = client(item, [[item]], [[], [{user: {login: 'github-actions[bot]'}, body: '👋 Welcome to the PM Tools & Templates community, @contributor!'}]]);
  assert.match(await welcome(github, repo, 9, 'issue'), /Already/);
  assert.deepEqual(github.writes, []);
});

test('welcome runs trusted source with pinned actions and scoped job permissions', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/welcome-new-contributors.yml'), 'utf8');
  assert.match(workflow, /^  workflow_run:\n    workflows: \[CI\]\n    types: \[in_progress\]/m);
  assert.match(workflow, /^permissions: \{\}$/m);
  assert.doesNotMatch(workflow, /pull_request_target|download-artifact|actions\/cache|write-all|secrets\./);
  const actions = [...workflow.matchAll(/uses: (\S+)/g)].map(match => match[1]);
  assert.ok(actions.length > 0);
  for (const action of actions) assert.match(action, /^actions\/(checkout|github-script)@[0-9a-f]{40}$/);
  const checkouts = actions.filter(action => action.startsWith('actions/checkout@')).length;
  assert.equal(workflow.match(/ref: \$\{\{ github\.sha \}\}\n          persist-credentials: false/g)?.length, checkouts);
  const target = workflow.split('  welcome-issue:')[0];
  assert.doesNotMatch(target, /: write/);
  const [issue, pr] = workflow.split('  welcome-issue:')[1].split('  welcome-pr:');
  assert.deepEqual(issue.match(/[\w-]+: write/g), ['issues: write']);
  assert.deepEqual(pr.match(/[\w-]+: write/g), ['pull-requests: write']);
});
