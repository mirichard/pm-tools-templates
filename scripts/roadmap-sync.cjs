'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const config = require('../.github/roadmap-sync.json');
const files = ['ROADMAP.md', 'backlog/roadmap-status.md'];
const marker = '<!-- roadmap-sync:v1 -->';
const start = '<!-- roadmap-sync:start -->';
const end = '<!-- roadmap-sync:end -->';
const message = 'docs(roadmap): refresh generated status';

function cell(value) {
  return String(value ?? '—').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\|/g, '&#124;').replace(/[\r\n]+/g, ' ')
    .replace(/\[/g, '&#91;').replace(/\]/g, '&#93;').replace(/`/g, '&#96;');
}

function replaceBlock(text, content) {
  if (text.split(start).length !== 2 || text.split(end).length !== 2 ||
      text.indexOf(end) < text.indexOf(start)) throw new Error('Invalid roadmap generated markers');
  return text.slice(0, text.indexOf(start) + start.length) + '\n' + content + '\n' +
    text.slice(text.indexOf(end));
}

// Retry only GitHub's internal failures. Never consume the partial data on a
// GraphqlResponseError or advance a cursor until a complete page has arrived.
async function* projectNodes(graphql, number, key, query, variables = {}) {
  const seen = new Set();
  let cursor = null;
  while (true) {
    let connection;
    for (const first of [25, 5, 1]) {
      try {
        const result = await graphql(query, {owner: config.projectOwner, number, first, cursor, ...variables});
        connection = result.user?.projectV2?.[key];
        break;
      } catch (error) {
        if (!Array.isArray(error.errors) || !error.errors.length ||
            !error.errors.every(e => e.type === 'INTERNAL')) throw error;
        if (first === 1) {
          const path = error.errors[0].path?.join('.') || key;
          throw new Error(`Project ${number} INTERNAL error at ${path} after three attempts; refusing partial synchronization`);
        }
      }
    }
    if (!Array.isArray(connection?.nodes) || typeof connection.pageInfo?.hasNextPage !== 'boolean' ||
        connection.nodes.some(node => !node)) {
      throw new Error(`Project ${number} ${key} unavailable; refusing partial synchronization`);
    }
    yield* connection.nodes;
    if (!connection.pageInfo.hasNextPage) return;
    cursor = connection.pageInfo.endCursor;
    if (!cursor || seen.has(cursor)) throw new Error('Missing or repeated Project pagination cursor');
    seen.add(cursor);
  }
}

// ProjectV2Item.content can fail even for a single item. Start from this
// repository's issues so drafts, PRs and foreign issues never need resolving.
async function repositoryMemberships(graphql) {
  const [owner, repo] = config.repository.split('/');
  const query = `query($owner:String!,$repo:String!,$login:String!,$roadmap:Int!,$sprint:Int!,$cursor:String) {
    user(login:$login) {
      roadmap:projectV2(number:$roadmap) { id }
      sprint:projectV2(number:$sprint) { id }
    }
    repository(owner:$owner,name:$repo) { issues(first:50,after:$cursor,states:[OPEN,CLOSED]) {
      totalCount pageInfo { hasNextPage endCursor }
      nodes { number projectItems(first:100,includeArchived:true) {
        pageInfo { hasNextPage } nodes { id project { id } }
      } }
    } }
  }`;
  const roadmap = new Map(), sprint = new Map();
  const issues = new Set(), cursors = new Set();
  let cursor = null, total, roadmapId, sprintId;
  while (true) {
    const result = await graphql(query, {owner, repo, cursor, login: config.projectOwner,
      roadmap: config.roadmapProject, sprint: config.sprintProject});
    const page = result.repository?.issues;
    roadmapId ??= result.user?.roadmap?.id;
    sprintId ??= result.user?.sprint?.id;
    total ??= page?.totalCount;
    if (!roadmapId || !sprintId || roadmapId === sprintId || result.user?.roadmap?.id !== roadmapId ||
        result.user?.sprint?.id !== sprintId || !Number.isInteger(total) || page?.totalCount !== total ||
        !Array.isArray(page.nodes) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Repository issue or Project inventory unavailable or changed during synchronization');
    }
    for (const issue of page.nodes) {
      const links = issue?.projectItems;
      if (!Number.isInteger(issue?.number) || issues.has(issue.number) ||
          !Array.isArray(links?.nodes) || links.pageInfo?.hasNextPage !== false) {
        throw new Error('Duplicate issue or incomplete Project memberships');
      }
      issues.add(issue.number);
      const linkedBoards = new Set();
      for (const link of links.nodes) {
        if (!link?.id || !link.project?.id) throw new Error('Missing Project item identity');
        const board = link.project.id === roadmapId ? roadmap : link.project.id === sprintId ? sprint : null;
        if (!board) continue;
        if (board.has(link.id) || linkedBoards.has(board)) throw new Error('Duplicate Project item identity');
        linkedBoards.add(board);
        board.set(link.id, issue.number);
      }
    }
    if (!page.pageInfo.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('Missing or repeated issue pagination cursor');
    cursors.add(cursor);
  }
  if (issues.size !== total) throw new Error('Incomplete repository issue inventory');
  return {roadmap, sprint};
}

async function projectItems(graphql, number, memberships) {
  // Discover all calendars and single selects once. Avoid expanding a nested
  // fieldValues connection for every item, including fields the report never uses.
  const fields = [];
  const variables = {};
  const fieldQuery = `query($owner:String!,$number:Int!,$first:Int!,$cursor:String) {
    user(login:$owner) { projectV2(number:$number) { fields(first:$first,after:$cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { __typename
        ... on ProjectV2SingleSelectField { name }
        ... on ProjectV2IterationField { name }
      }
    } } }
  }`;
  for await (const field of projectNodes(graphql, number, 'fields', fieldQuery)) {
    if (!field.__typename) throw new Error('Missing Project field type');
    if (!['ProjectV2SingleSelectField', 'ProjectV2IterationField'].includes(field.__typename)) continue;
    if (!field.name || ['archived', 'number'].includes(field.name) || fields.some(f => f.name === field.name)) {
      throw new Error('Missing, reserved or duplicate Project field name');
    }
    const i = fields.length;
    variables[`field${i}`] = field.name;
    fields.push({name: field.name, value: field.__typename === 'ProjectV2IterationField' ? 'title' : 'name'});
  }
  if (!fields.some(f => f.name === 'Status')) throw new Error(`Project ${number} Status field unavailable`);

  // Only numeric aliases enter the query. Board-controlled names are variables.
  const definitions = fields.map((_, i) => `$field${i}:String!`).join(',');
  const selections = fields.map(({value}, i) => {
    const type = value === 'title' ? 'ProjectV2ItemFieldIterationValue' : 'ProjectV2ItemFieldSingleSelectValue';
    return `f${i}:fieldValueByName(name:$field${i}) { ... on ${type} { ${value} } }`;
  }).join('\n');
  const itemQuery = `query($owner:String!,$number:Int!,$first:Int!,$cursor:String,${definitions}) {
    user(login:$owner) { projectV2(number:$number) { items(first:$first,after:$cursor,archivedStates:[NOT_ARCHIVED,ARCHIVED]) {
      pageInfo { hasNextPage endCursor }
      nodes { id isArchived
        ${selections}
      }
    } } }
  }`;
  const items = [];
  const seen = new Set();
  for await (const item of projectNodes(graphql, number, 'items', itemQuery, variables)) {
    if (!item.id || seen.has(item.id)) throw new Error('Missing or duplicate Project item ID');
    seen.add(item.id);
    if (!memberships.has(item.id)) continue;
    if (typeof item.isArchived !== 'boolean') throw new Error('Missing Project item archive state');
    const values = Object.create(null);
    for (const [i, {name, value}] of fields.entries()) {
      const selected = item[`f${i}`];
      if (selected === null) continue; // An unassigned field is different from a missing response.
      if (typeof selected?.[value] !== 'string') throw new Error(`Project ${number} field value unavailable`);
      values[name] = selected[value];
    }
    items.push({number: memberships.get(item.id), archived: item.isArchived, ...values});
  }
  if (items.length !== memberships.size) throw new Error(`Project ${number} missing expected issue items`);
  if (!items.length) throw new Error(`Project ${number} returned no repository issues`);
  return items;
}

async function collect(github, graphql) {
  const [owner, repo] = config.repository.split('/');
  const memberships = await repositoryMemberships(graphql);
  const roadmap = await projectItems(graphql, config.roadmapProject, memberships.roadmap);
  const sprint = await projectItems(graphql, config.sprintProject, memberships.sprint);
  const open = await github.paginate(github.rest.issues.listForRepo, {owner, repo, state: 'open', per_page: 100});
  const numbers = new Set([...open.filter(x => !x.pull_request).map(x => x.number),
    ...roadmap.map(x => x.number), ...sprint.map(x => x.number), ...config.retainedIssues]);
  const issues = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const {data} = await github.rest.issues.get({owner, repo, issue_number: number});
    if (data.pull_request) throw new Error(`Expected issue #${number}, received PR`);
    issues.push({number, title: data.title, state: data.state, reason: data.state_reason,
      parent: data.parent_issue_url ? Number(data.parent_issue_url.split('/').pop()) : null,
      milestone: data.milestone ? {number: data.milestone.number, title: data.milestone.title, state: data.milestone.state} : null,
      types: data.labels.map(x => x.name).filter(x => x.startsWith('type:')).sort()});
  }
  return {issues, roadmap, sprint};
}

function render(snapshot, nextVersion) {
  const roadmap = new Map(snapshot.roadmap.map(x => [x.number, x]));
  const sprint = new Map(snapshot.sprint.map(x => [x.number, x]));
  const issues = [...snapshot.issues].sort((a, b) => a.number - b.number);
  const canonical = {nextVersion: nextVersion ?? null, issues, roadmap: [...snapshot.roadmap].sort((a,b) => a.number-b.number),
    sprint: [...snapshot.sprint].sort((a,b) => a.number-b.number)};
  const digest = crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
  const warnings = [];
  const rows = [];
  const commitments = [];
  const link = n => `[#${n}](https://github.com/${config.repository}/issues/${n})`;
  for (const issue of issues) {
    const r = roadmap.get(issue.number), s = sprint.get(issue.number);
    const sprintAssignments = Object.entries(s || {}).filter(([name, value]) =>
      value && (name === 'Sprint' || /^v\d+\.\d+ Sprint$/.test(name)));
    const sprintTitle = sprintAssignments.map(([, value]) => value).join(' / ');
    if (sprintAssignments.length > 1) warnings.push(`#${issue.number}: multiple sprint calendars assigned; review planning intent`);
    if (issue.state === 'open' && (!r || r.archived)) warnings.push(`#${issue.number}: missing or archived roadmap item`);
    if (issue.state === 'open' && (!r?.Outcome || !r?.Horizon)) warnings.push(`#${issue.number}: missing Outcome or Horizon`);
    if (issue.types.length !== 1) warnings.push(`#${issue.number}: expected exactly one type label`);
    for (const [name, item] of [['Roadmap', r], ['Sprint', s]]) {
      if (!item) continue;
      if (!item.Status) warnings.push(`#${issue.number}: ${name} Status missing`);
      if (issue.state === 'closed' && item.Status !== 'Done') warnings.push(`#${issue.number}: closed issue / ${name} ${item.Status || 'unset'}`);
      if (issue.state === 'open' && item.Status === 'Done') warnings.push(`#${issue.number}: open issue / ${name} Done; acceptance review required`);
    }
    if (r && s && r.Status !== s.Status) warnings.push(`#${issue.number}: board statuses differ (${r.Status || 'unset'} / ${s.Status || 'unset'})`);
    if (sprintTitle && !s.archived && !issue.milestone) warnings.push(`#${issue.number}: assigned sprint has no release milestone`);
    if (issue.state === 'open' && issue.milestone?.state === 'closed') warnings.push(`#${issue.number}: open issue in closed milestone ${issue.milestone.number}`);
    const version = issue.milestone?.title.match(/^v(\d+\.\d+\.\d+)(?:\s|$)/)?.[1];
    if (issue.state === 'open' && s && !s.archived && issue.milestone?.state === 'open' && version && nextVersion && version !== nextVersion) {
      warnings.push(`#${issue.number}: release milestone v${version} differs from manifest nextVersion v${nextVersion}; review release intent`);
    }
    const release = issue.milestone ? `[${cell(issue.milestone.title)}](https://github.com/${config.repository}/milestone/${issue.milestone.number})` : '—';
    const state = issue.state === 'closed' ? `Closed (${issue.reason || 'unspecified'})` : 'Open';
    rows.push(`| ${link(issue.number)} — ${cell(issue.title)} | ${cell(state)} | ${issue.parent ? link(issue.parent) : 'Standalone'} | ${cell(r?.Outcome)} | ${cell(r?.Horizon)} | ${cell(r?.Status)} | ${cell(sprintTitle)} | ${cell(s?.Status)} | ${release} |`);
    if (sprintTitle && !s.archived) commitments.push(`| ${cell(sprintTitle)} | ${link(issue.number)} — ${cell(issue.title)} | ${cell(state)} | ${cell(s.Status)} | ${release} |`);
  }
  const note = `Snapshot fingerprint: \`${digest}\`. Values are copied from issues and Projects, not inferred acceptance or release claims.\n\n`;
  const alerts = warnings.length ? warnings.map(x => `- ${cell(x)}`).join('\n') : 'No issue/Project state or mapping gaps detected. This does not validate acceptance evidence or narrative decisions.';
  const summary = note + '| Sprint | Issue | Issue state | Board status | Release milestone |\n| --- | --- | --- | --- | --- |\n' +
    (commitments.join('\n') || '| — | No assigned sprint items | — | — | — |') +
    `\n\n[Full status and drift report](backlog/roadmap-status.md). ${warnings.length} drift flag(s) require review.\n`;
  const register = '# Current roadmap status\n\nGenerated; do not edit by hand. [Policy](../docs/roadmap-sync.md) · [Decision register](roadmap-alignment.md).\n\n' + note +
    '## Drift requiring review\n\n' + alerts + '\n\n## Issue and Project values\n\n' +
    '| Issue | Issue state | Parent | Outcome | Horizon | Roadmap status | Sprint | Sprint status | Release milestone |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n' + rows.join('\n') + '\n';
  return {summary, register, warnings, digest};
}

async function publish(github, contents, report, baseSha) {
  const [owner, repo] = config.repository.split('/');
  const args = {owner, repo};
  let ref;
  try { ref = (await github.rest.git.getRef({...args, ref: `heads/${config.branch}`})).data; }
  catch (error) { if (error.status !== 404) throw error; }
  if (ref) {
    const head = (await github.rest.git.getCommit({...args, commit_sha: ref.object.sha})).data;
    // Never overwrite a maintainer's edits on the reserved automation branch.
    if (head.message !== message) throw new Error('Automation branch has an unrecognized commit; manual reconciliation required');
  }
  const prs = await github.paginate(github.rest.pulls.list, {...args, state: 'open', head: `${owner}:${config.branch}`, base: config.defaultBranch, per_page: 100});
  if (prs.length > 1) throw new Error('Multiple synchronization PRs; manual reconciliation required');
  if (prs.length && !prs[0].body?.startsWith(marker)) throw new Error('Reserved branch PR is not owned by this workflow');
  if (ref) {
    let identical = true;
    for (const path of files) {
      const data = (await github.rest.repos.getContent({...args, path, ref: ref.object.sha})).data;
      identical &&= data.encoding === 'base64' && Buffer.from(data.content, 'base64').toString('utf8') === contents[path];
    }
    // A pending PR with the same content needs no new commit or PR update.
    if (identical && prs.length) return prs[0].html_url;
  }
  const base = (await github.rest.git.getCommit({...args, commit_sha: baseSha})).data;
  const tree = (await github.rest.git.createTree({...args, base_tree: base.tree.sha,
    tree: files.map(path => ({path, mode: '100644', type: 'blob', content: contents[path]}))})).data;
  const parents = ref && ref.object.sha !== baseSha ? [ref.object.sha, baseSha] : [baseSha];
  const commit = (await github.rest.git.createCommit({...args, message, tree: tree.sha, parents})).data;
  if (ref) await github.rest.git.updateRef({...args, ref: `heads/${config.branch}`, sha: commit.sha, force: false});
  else await github.rest.git.createRef({...args, ref: `refs/heads/${config.branch}`, sha: commit.sha});
  const body = `${marker}\nRefresh generated issue/Project values. ${report.warnings.length} drift flag(s); review backlog/roadmap-status.md.\n\nHuman review must resolve conflicts and assess changed scope, acceptance and residual work. This PR does not change issues, planning fields or priorities.\n\nSnapshot: \`${report.digest}\`. Read [the operating policy](https://github.com/${config.repository}/blob/${config.defaultBranch}/docs/roadmap-sync.md).\n\nChecks on token-created PRs may require maintainer approval; do not merge without required checks.`;
  if (prs.length) {
    await github.rest.pulls.update({...args, pull_number: prs[0].number, body});
    return prs[0].html_url;
  }
  return (await github.rest.pulls.create({...args, base: config.defaultBranch, head: config.branch,
    title: 'docs(roadmap): synchronize issue and project status', body})).data.html_url;
}

// Reuse the capture time for identical source data, including an unmerged proposal.
function snapshotTime(digest, candidates, now = new Date().toISOString()) {
  for (const text of candidates) {
    if (!text.includes(`Snapshot fingerprint: \`${digest}\``)) continue;
    const match = text.match(/^Snapshot updated at: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) \(UTC\)\.$/m);
    if (match && !Number.isNaN(Date.parse(match[1]))) return match[1];
  }
  return now;
}

async function run({github, writer, graphql, core, preview = true}) {
  if (!preview && (!writer || writer === github)) throw new Error('Dedicated roadmap writer client required for publication');
  const snapshot = await collect(github, graphql);
  const [owner, repo] = config.repository.split('/');
  // Read one immutable main commit; do not publish from an arbitrary dispatched branch.
  const baseSha = (await github.rest.repos.getBranch({owner, repo, branch: config.defaultBranch})).data.commit.sha;
  const manifestFile = (await github.rest.repos.getContent({owner, repo, path: 'release.json', ref: baseSha})).data;
  if (manifestFile.type !== 'file' || manifestFile.encoding !== 'base64') throw new Error('Cannot read release manifest');
  const manifest = JSON.parse(Buffer.from(manifestFile.content, 'base64').toString('utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(manifest.nextVersion || '')) throw new Error('Invalid release nextVersion');
  const report = render(snapshot, manifest.nextVersion);
  const originals = {};
  for (const path of files) {
    const data = (await github.rest.repos.getContent({owner, repo, path, ref: baseSha})).data;
    if (data.type !== 'file' || data.encoding !== 'base64') throw new Error(`Cannot read ${path}`);
    originals[path] = Buffer.from(data.content, 'base64').toString('utf8');
  }
  const candidates = [originals['backlog/roadmap-status.md']];
  // A pending PR must retain its timestamp across unchanged runs before merge.
  try {
    const data = (await github.rest.repos.getContent({owner, repo,
      path: 'backlog/roadmap-status.md', ref: config.branch})).data;
    if (data.type !== 'file' || data.encoding !== 'base64') throw new Error('Cannot read pending snapshot');
    candidates.push(Buffer.from(data.content, 'base64').toString('utf8'));
  } catch (error) { if (error.status !== 404) throw error; }
  const updatedAt = snapshotTime(report.digest, candidates);
  const freshness = `Snapshot updated at: ${updatedAt} (UTC).\n\n` +
    `[Latest synchronization checks](https://github.com/${config.repository}/actions/workflows/roadmap-sync.yml) — includes successful checks with no data changes. A check does not publish to main until its PR is merged.\n\n`;
  report.summary = freshness + report.summary;
  report.register = report.register.replace('Snapshot fingerprint:', freshness + 'Snapshot fingerprint:');
  const contents = {
    'ROADMAP.md': replaceBlock(originals['ROADMAP.md'], report.summary),
    'backlog/roadmap-status.md': report.register
  };
  const changed = files.some(path => contents[path] !== originals[path]);
  fs.mkdirSync('roadmap-sync-preview', {recursive: true});
  fs.writeFileSync('roadmap-sync-preview/roadmap.md', contents['ROADMAP.md']);
  fs.writeFileSync('roadmap-sync-preview/status.md', report.register);
  await core.summary.addRaw(`Roadmap reconciliation: ${report.warnings.length} drift flag(s). Changed: ${changed}. Preview: ${preview}.\n\n${report.warnings.map(cell).join('\n')}`).write();
  if (!preview && !changed) {
    const prs = await github.paginate(github.rest.pulls.list, {owner, repo, state: 'open', head: `${owner}:${config.branch}`, base: config.defaultBranch, per_page: 100});
    if (prs.length > 1 || prs.some(pr => !pr.body?.startsWith(marker))) throw new Error('Unrecognized synchronization PR');
    for (const pr of prs) await writer.rest.pulls.update({owner, repo, pull_number: pr.number, state: 'closed'});
  }
  if (!preview && changed) {
    const url = await publish(writer, contents, report, baseSha);
    core.info(`Synchronization PR: ${url}`);
  }
  return {changed, warnings: report.warnings};
}

module.exports = {snapshotTime, cell, replaceBlock, projectItems, collect, render, publish, run};
