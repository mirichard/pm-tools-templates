'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const config = require('../.github/roadmap-sync.json');
const files = ['ROADMAP.md', 'backlog/roadmap-status.md'];
const marker = '<!-- roadmap-sync:v1 -->';
const start = '<!-- roadmap-sync:start -->';
const end = '<!-- roadmap-sync:end -->';
const strategicStart = '<!-- strategic-roadmap:start -->';
const strategicEnd = '<!-- strategic-roadmap:end -->';
const message = 'docs(roadmap): refresh generated status';

function cell(value) {
  return String(value ?? '—').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\|/g, '&#124;').replace(/[\r\n]+/g, ' ')
    .replace(/\[/g, '&#91;').replace(/\]/g, '&#93;').replace(/`/g, '&#96;');
}

function blockRange(text, first, last) {
  if (text.split(first).length !== 2 || text.split(last).length !== 2 ||
      text.indexOf(last) < text.indexOf(first)) throw new Error('Invalid roadmap generated markers');
  return [text.indexOf(first), text.indexOf(last) + last.length];
}

function replaceMarkedBlock(text, content, first, last) {
  const [from, to] = blockRange(text, first, last);
  return text.slice(0, from + first.length) + '\n' + content + '\n' +
    text.slice(to - last.length);
}

function replaceBlock(text, content) {
  return replaceMarkedBlock(text, content, start, end);
}

function replaceStrategicBlock(text, content) {
  return replaceMarkedBlock(text, content, strategicStart, strategicEnd);
}

function replaceGeneratedBlocks(text, summary, strategic) {
  const [a,b] = blockRange(text, start, end);
  const [c,d] = blockRange(text, strategicStart, strategicEnd);
  if (a < d && c < b) throw new Error('Overlapping roadmap generated markers');
  return replaceStrategicBlock(replaceBlock(text, summary), strategic);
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

async function projectItems(graphql, number) {
  // Discover all calendars and single selects once. Avoid expanding a nested
  // fieldValues connection for every item, including fields the report never uses.
  const fields = [];
  // Filter on the board before resolving content. GitHub can fail resolving
  // unrelated items, and Issue.projectItems may not return user-owned boards.
  const variables = {filter: `is:issue repo:${config.repository}`};
  const fieldQuery = `query($owner:String!,$number:Int!,$first:Int!,$cursor:String) {
    user(login:$owner) { projectV2(number:$number) { public fields(first:$first,after:$cursor) {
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
  const itemQuery = `query($owner:String!,$number:Int!,$first:Int!,$cursor:String,$filter:String!,${definitions}) {
    user(login:$owner) { projectV2(number:$number) { public
      items(first:$first,after:$cursor,archivedStates:[NOT_ARCHIVED,ARCHIVED],query:$filter) {
      pageInfo { hasNextPage endCursor }
      nodes { id isArchived content { __typename ... on Issue { number repository { nameWithOwner } } }
        ${selections}
      }
    } } }
  }`;
  const items = [];
  const ids = new Set(), numbers = new Set();
  for await (const item of projectNodes(graphql, number, 'items', itemQuery, variables)) {
    const issue = item.content;
    if (!item.id || typeof item.isArchived !== 'boolean' || issue?.__typename !== 'Issue' ||
        issue.repository?.nameWithOwner !== config.repository || !Number.isInteger(issue.number) || issue.number < 1) {
      throw new Error(`Project ${number} returned an invalid repository issue`);
    }
    if (ids.has(item.id) || numbers.has(issue.number)) throw new Error(`Duplicate Project ${number} issue item`);
    ids.add(item.id);
    numbers.add(issue.number);
    const values = Object.create(null);
    for (const [i, {name, value}] of fields.entries()) {
      const selected = item[`f${i}`];
      if (selected === null) continue; // An unassigned field is different from a missing response.
      if (typeof selected?.[value] !== 'string') throw new Error(`Project ${number} field value unavailable`);
      values[name] = selected[value];
    }
    items.push({number: issue.number, archived: item.isArchived, ...values});
  }
  if (!items.length) throw new Error(`Project ${number} returned no repository issues`);
  return items;
}

// Enforce visibility for the public report without changing the access policy
// of planning workflows that also import projectItems for private boards.
async function readBoards(graphql, core) {
  const readPublicPage = async (query, variables) => {
    const response = await graphql(query, variables);
    if (response.user?.projectV2?.public !== true) {
      throw new Error(`Project ${variables.number} is not public or unavailable`);
    }
    return response;
  };
  const roadmap = await projectItems(readPublicPage, config.roadmapProject);
  const sprint = await projectItems(readPublicPage, config.sprintProject);
  core?.info(`Public project reads verified for ${roadmap.length} roadmap and ${sprint.length} sprint issues.`);
  return {roadmap, sprint};
}

async function collect(github, graphql) {
  const [owner, repo] = config.repository.split('/');
  const {roadmap, sprint} = await readBoards(graphql);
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

// Reviewed stakeholder placement is a separate, conservative presentation layer:
// it is never a Project horizon, sprint, issue state, milestone or release write.
const placements = ['Q1', 'Q2', 'Q3', 'Q4', 'undated'];
const activeStatuses = new Set(['Todo', 'In Progress', 'In Review / Validation']);
function uniqueIssueMap(items, label) {
  const result = new Map();
  for (const item of items) {
    if (!Number.isInteger(item.number) || item.number < 1 || result.has(item.number)) {
      throw new Error(`Invalid or duplicate ${label} issue number`);
    }
    result.set(item.number, item);
  }
  return result;
}

function strategicConfig(strategy) {
  if (!strategy || !Number.isInteger(strategy.year) ||
      !/^\d+\.\d+\.\d+$/.test(strategy.anchorVersion || '') ||
      !Number.isInteger(strategy.approvedMilestone) || strategy.approvedMilestone < 1 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(strategy.reviewedAt || '') ||
      !Array.isArray(strategy.outcomes) || !Array.isArray(strategy.groups)) {
    throw new Error('Invalid strategic-roadmap configuration');
  }
  const outcomes = new Map();
  for (const outcome of strategy.outcomes) {
    if (!/^[A-Z]\d+$/.test(outcome.key || '') || !outcome.label ||
        outcomes.has(outcome.key)) throw new Error('Invalid or duplicate strategic outcome');
    outcomes.set(outcome.key, outcome.label);
  }
  const reviewed = new Map();
  for (const [index, group] of strategy.groups.entries()) {
    if (!outcomes.has(group.outcome) || !placements.includes(group.placement) ||
        !group.label || !Array.isArray(group.items) || !group.items.length) {
      throw new Error('Invalid strategic-roadmap group');
    }
    for (const item of group.items) {
      if (!Number.isInteger(item.number) || item.number < 1 || reviewed.has(item.number) ||
          typeof item.horizon !== 'string' ||
          (item.parent !== null && (!Number.isInteger(item.parent) || item.parent < 1)) ||
          typeof item.sprint !== 'string' ||
          (item.milestone !== null && (!Number.isInteger(item.milestone) || item.milestone < 1)) ||
          (group.placement !== 'undated' && (typeof item.title !== 'string' || !item.title)) ||
          (group.placement === 'Q1' && item.milestone !== strategy.approvedMilestone) ||
          (group.placement !== 'Q1' && group.placement !== 'undated' &&
           (item.milestone !== null || item.sprint !== '')) ||
          (item.statusConflict && (item.number !== 1763 || item.statusConflict.roadmap !== 'In Progress' ||
           item.statusConflict.sprint !== 'In Review / Validation')) ||
          (item.paused && group.placement !== 'undated')) {
        throw new Error('Invalid or duplicate strategic-roadmap issue placement');
      }
      reviewed.set(item.number, {group, index, item});
    }
  }
  return {outcomes, reviewed};
}

function strategicOutcome(value, outcomes) {
  const key = typeof value === 'string' ? value.match(/^([A-Z]\d+)(?:\s+-\s+.+)?$/)?.[1] : null;
  return outcomes.has(key) ? key : 'unmapped';
}

function sprintTitles(item) {
  return Object.entries(item || {}).filter(([name, value]) =>
    value && (name === 'Sprint' || /^v\d+\.\d+ Sprint$/.test(name))).map(([, value]) => value);
}

function renderStrategic(snapshot, nextVersion, strategy = config.strategicRoadmap) {
  const {outcomes, reviewed} = strategicConfig(strategy);
  const issues = uniqueIssueMap(snapshot.issues, 'source');
  const roadmap = uniqueIssueMap(snapshot.roadmap, 'roadmap');
  const sprint = uniqueIssueMap(snapshot.sprint, 'sprint');
  const anchored = nextVersion === strategy.anchorVersion;
  const records = [];
  const sorted = [...issues.values()].filter(issue => issue.state === 'open').sort((a,b) => a.number-b.number);
  for (const issue of sorted) {
    const r = roadmap.get(issue.number), s = sprint.get(issue.number);
    const outcome = strategicOutcome(r?.Outcome, outcomes);
    const plan = reviewed.get(issue.number);
    const assignments = sprintTitles(s);
    const actualSprint = assignments.join(' / ');
    const milestone = issue.milestone?.number ?? null;
    const sameStatus = !s?.Status || r?.Status === s.Status;
    const documentedConflict = plan?.item.statusConflict &&
      r?.Status === plan.item.statusConflict.roadmap && s?.Status === plan.item.statusConflict.sprint;
    const statusValid = plan?.item.paused
      ? r?.Status === 'Paused' && (!s?.Status || s.Status === 'Paused')
      : activeStatuses.has(r?.Status) && (!s?.Status || activeStatuses.has(s.Status)) &&
        (sameStatus || documentedConflict);
    let valid = !!plan && outcome === plan.group.outcome && !r?.archived && !s?.archived &&
      r?.Horizon === plan.item.horizon && (issue.parent ?? null) === plan.item.parent &&
      assignments.length <= 1 && actualSprint === plan.item.sprint &&
      milestone === plan.item.milestone && statusValid;
    if (valid && plan.group.placement !== 'undated') {
      valid = anchored && issue.title === plan.item.title;
      if (valid && plan.group.placement === 'Q1') {
        const version = issue.milestone?.title?.match(/^v(\d+\.\d+\.\d+)(?:\s|$)/)?.[1];
        valid = milestone === strategy.approvedMilestone && version === nextVersion &&
          issue.milestone.state === 'open' && !!s?.Status;
      } else if (valid) {
        // Reviewed hypotheses are never promoted automatically by a newly
        // assigned milestone or iteration, even if the board horizon is Next.
        valid = !issue.milestone && assignments.length === 0;
      }
    }
    records.push({number:issue.number, title:issue.title, outcome,
      placement:valid ? plan.group.placement : 'undated',
      group:valid ? plan.group.label : 'Needs placement review',
      groupIndex:valid ? plan.index : strategy.groups.length,
      horizon:r?.Horizon ?? null, needsReview:!valid});
  }

  const link = n => `[#${n}](https://github.com/${config.repository}/issues/${n})`;
  const formatCell = items => {
    const groups = new Map();
    for (const item of items) {
      if (!groups.has(item.groupIndex)) groups.set(item.groupIndex, []);
      groups.get(item.groupIndex).push(item);
    }
    const chunks = [];
    for (const [, values] of [...groups.entries()].sort((a,b) => a[0]-b[0])) {
      if (values[0].needsReview) {
        chunks.push('Needs placement review: ' + values.map(x =>
          `${link(x.number)} ${cell(x.title)}`).join('; '));
      } else {
        chunks.push(`${cell(values[0].group)} ${values.map(x => link(x.number)).join(', ')}`);
      }
    }
    return chunks.join('; ') || '—';
  };
  const rows = [];
  const ordered = [...outcomes.entries()];
  if (records.some(x => x.outcome === 'unmapped')) ordered.push(['unmapped','Unmapped / review']);
  for (const [key,label] of ordered) {
    const row = records.filter(x => x.outcome === key);
    const cells = placements.map(placement => {
      const selected = row.filter(x => x.placement === placement);
      if (key === 'M1' && placement !== 'undated' && !selected.length) return 'Continuous maintenance';
      return formatCell(selected);
    });
    rows.push(`| ${cell(label)} · ${row.length} | ${cells.join(' | ')} |`);
  }
  const needsReview = records.filter(x=>x.needsReview).length;
  const next = records.filter(x=>x.placement==='Q2'&&x.horizon==='Next').length;
  const later = records.filter(x=>x.placement==='Q2'&&x.horizon==='Later').length;
  const missingReviewed = [...reviewed.keys()].filter(number => !issues.has(number)).length;
  const reviewNote = anchored
    ? ''
    : '\n\n**Editorial placement review required:** the manifest draft target differs from the reviewed release anchor; dated placements are withheld until the owner reviews the strategy.';
  const missingNote = missingReviewed
    ? ` ${missingReviewed} reviewed source record(s) are absent from this snapshot; no placement or closure is inferred for them.`
    : '';
  const summary = `**${records.length} open issue records represented once.** ${needsReview} require placement review in the undated column. Reviewed placement policy: ${cell(strategy.reviewedAt)}. Counts are records, not delivery effort.${missingNote}${reviewNote}\n\n` +
    '| Outcome (open records) | Q1 · Approved | Q2 · Next candidates | Q3 · Proposed refinement | Q4+ · Later options | Undated / paused / ongoing |\n' +
    '| --- | --- | --- | --- | --- | --- |\n' + rows.join('\n') +
    `\n\n**Q2 candidate records:** ${next} with Project horizon Next and ${later} Later refinement candidate(s), not selected delivery scope. [Complete issue-level status and drift report](backlog/roadmap-status.md).\n`;
  return {summary, records};
}

function render(snapshot, nextVersion, strategy = config.strategicRoadmap) {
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
  const strategic = renderStrategic(snapshot, nextVersion, strategy);
  return {summary, register, warnings, digest, strategic:strategic.summary, strategicRecords:strategic.records};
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
  const configFile = (await github.rest.repos.getContent({owner, repo, path: '.github/roadmap-sync.json', ref: baseSha})).data;
  if (configFile.type !== 'file' || configFile.encoding !== 'base64') throw new Error('Cannot read roadmap configuration');
  const baseConfig = JSON.parse(Buffer.from(configFile.content, 'base64').toString('utf8'));
  for (const key of ['repository','projectOwner','roadmapProject','sprintProject','branch','defaultBranch','retainedIssues']) {
    if (JSON.stringify(baseConfig[key]) !== JSON.stringify(config[key])) throw new Error('Roadmap source configuration changed during collection; rerun from main');
  }
  if (!baseConfig.strategicRoadmap) throw new Error('Missing strategic-roadmap configuration at source revision');
  const report = render(snapshot, manifest.nextVersion, baseConfig.strategicRoadmap);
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
    'ROADMAP.md': replaceGeneratedBlocks(originals['ROADMAP.md'], report.summary, report.strategic),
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

module.exports = {snapshotTime, cell, replaceBlock, replaceStrategicBlock, replaceGeneratedBlocks, projectItems, readBoards, collect, render, renderStrategic, publish, run};
