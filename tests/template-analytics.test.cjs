'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {parseRating, aggregate, render, reports, track, upsertReport} = require('../scripts/template-analytics.cjs');
const now = new Date('2026-09-21T06:00:00Z');
const body = (name = 'Template', stars = 5) => `### Template Name\n\n${name}\n\n### Overall Rating\n\n${'⭐'.repeat(stars)} (${stars} ${stars === 1 ? 'star' : 'stars'}) - Rating\n\n### Category Ratings\n\n- [ ] ✅ **Ease of Use** - Easy\n- [x] 🎯 **Effectiveness** - Effective\n- [X] 📚 **Documentation** - Clear\n\n### Your Experience Level\n\nSenior PM (7+ years)\n\n### Project Type\n\n_No response_`;
const issue = (name, stars, extra = {}) => ({number: 1, body: body(name, stars), created_at: now.toISOString(), labels: [{name: 'template-rating'}], ...extra});
const repo = {owner: 'owner', repo: 'repo'};
function mock(issues = [], comments = []) {
  const calls = [];
  const api = Object.fromEntries(['listForRepo', 'listComments', 'get', 'create', 'update', 'createComment', 'updateComment', 'addLabels', 'removeLabel'].map(name => [name,
    async args => { calls.push([name, args]); return {data: name === 'get' ? issues[0] : {number: 9}}; }]));
  return {calls, rest: {issues: api}, paginate: async (method, args) => {
    calls.push(['paginate', args]);
    return method === api.listComments ? comments : issues;
  }};
}

test('parses all legacy star ratings and only checked emoji-prefixed categories', () => {
  for (let stars = 1; stars <= 5; stars++) {
    const rating = parseRating(issue('Template', stars));
    assert.equal(rating.stars, stars);
    assert.deepEqual(rating.categories, ['Effectiveness', 'Documentation']);
    assert.equal(rating.project, 'Not provided');
  }
});

test('rejects missing, out-of-range, duplicate and contradictory rating fields', () => {
  for (const value of ['', '### Overall Rating\n⭐ (0 stars)', body('', 4), body('Template', 4).replace('(4 stars)', '(5 stars)'), body() + '\n### Overall Rating\n⭐ (1 star)']) {
    assert.equal(parseRating({body: value}).valid, false);
  }
});

test('creation window excludes old updated issues, future submissions and PRs', () => {
  const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
  const stats = aggregate([issue('Included', 5, {created_at: cutoff}), issue('Old', 1, {created_at: '2020-01-01', updated_at: now.toISOString()}), issue('Future', 1, {created_at: '2099-01-01'}), issue('PR', 1, {pull_request: {}})], now);
  assert.equal(stats.count, 1);
  assert.equal(stats.average, 5);
});

test('invalid submissions are excluded from denominators, never treated as one star', () => {
  const stats = aggregate([issue('A', 5), issue('A', 3), issue('Bad', 1, {body: ''})], now);
  assert.equal(stats.count, 2);
  assert.equal(stats.invalid, 1);
  assert.equal(stats.average, 4);
  assert.equal(stats.distribution[1], 0);
  assert.match(render(stats), /50\.0%/);
});

test('per-template averages drive both review shortlists and improvement results', () => {
  const stats = aggregate([1, 1, 1].map(stars => issue('Low', stars)).concat([4, 4, 5].map(stars => issue('Good', stars))), now);
  const candidates = render(stats, true);
  assert.match(candidates, /Good/);
  assert.doesNotMatch(candidates, /\| Low \|/);
  assert.match(render(stats), /Legacy templates with averages below 3\n\n[^]*\| Low \| 3 \| 1\.00 \|/);
});

test('empty dataset reports unavailable average, not success', () => {
  const report = render(aggregate([], now));
  assert.match(report, /N\/A — no valid ratings/);
  assert.doesNotMatch(report, /All templates performing well|Marketplace ready/);
});

test('untrusted names cannot create mentions, links, tables or HTML', () => {
  const report = render(aggregate([issue('@person | [link](url) <script>', 5)], now));
  assert.doesNotMatch(report, /@person|<script>|\[link\]\(url\)/);
  assert.match(report, /&#64;person/);
});

test('preview consumes paginated result beyond 100 records and makes no writes', async t => {
  const github = mock(Array.from({length: 130}, () => issue('A', 4)));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-test-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const stats = await reports({github, context: {repo}, now, directory});
  assert.equal(stats.count, 130);
  assert.equal(github.calls.length, 1);
  assert.equal(github.calls[0][0], 'paginate');
  assert.equal(github.calls[0][1].per_page, 100);
  assert.ok(fs.existsSync(path.join(directory, 'ratings.md')));
});

test('publication updates stable bot-owned reports and does not overwrite human issues', async () => {
  const github = mock([{number: 1, user: {type: 'User'}, body: '<!-- marker -->'}, {number: 2, user: {type: 'Bot'}, body: '<!-- marker -->'}]);
  await upsertReport(github, repo, {label: 'report', marker: '<!-- marker -->', title: 'Report', body: 'Report', legacyTitle: 'Legacy'});
  assert.equal(github.calls.at(-1)[0], 'update');
  assert.equal(github.calls.at(-1)[1].issue_number, 2);
});

test('publication reuses latest legacy report, refuses ambiguous current reports', async () => {
  const github = mock([1, 2].map(number => ({number, user: {type: 'Bot'}, title: 'Legacy report', body: ''})));
  const options = {label: 'report', marker: '<!-- marker -->', title: 'Report', body: 'Report', legacyTitle: 'Legacy'};
  await upsertReport(github, repo, options);
  assert.equal(github.calls.at(-1)[1].issue_number, 2);
  const duplicate = mock([1, 2].map(number => ({number, user: {type: 'Bot'}, body: '<!-- marker -->'})));
  await assert.rejects(upsertReport(duplicate, repo, options), /Multiple current/);
});

test('edited malformed rating updates tracking and removes stale star label', async () => {
  const github = mock([issue('A', 5, {body: '', labels: [{name: 'template-rating'}, {name: 'rating-5-star'}, {name: 'analytics-tracked'}]})],
    [{id: 42, user: {type: 'Bot'}, body: '<!-- template-analytics:rating -->'}]);
  await track({github, context: {repo, payload: {issue: {number: 1}}}});
  assert.ok(github.calls.some(([name]) => name === 'updateComment'));
  assert.deepEqual(github.calls.filter(([name]) => name === 'removeLabel').map(([, args]) => args.name), ['rating-5-star', 'analytics-tracked']);
  assert.deepEqual(github.calls.at(-1)[1].labels, ['analytics-invalid']);
});

test('API failures propagate instead of claiming publication', async t => {
  const github = mock();
  github.paginate = async () => { throw new Error('API unavailable'); };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-test-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  await assert.rejects(reports({github, context: {repo}, now, directory, publish: true}), /API unavailable/);
});

test('manual publication is a distinct default-branch workflow, never a preview input', () => {
  const {shouldPublish} = require('../scripts/template-analytics.cjs');
  for (const preview of [undefined, null, true, false, '', 'true', 'false', 'yes']) {
    assert.equal(shouldPublish({eventName: 'workflow_dispatch', workflow: 'Template Analytics & Usage Tracking',
      ref: 'refs/heads/main', payload: {repository: {default_branch: 'main'}, inputs: {preview}}}), false);
  }
  const manual = {eventName: 'workflow_dispatch', workflow: 'Publish Template Analytics Reports',
    ref: 'refs/heads/main', payload: {repository: {default_branch: 'main'}}};
  assert.equal(shouldPublish(manual), true);
  assert.equal(shouldPublish({...manual, ref:'refs/heads/feature'}), false);
  assert.equal(shouldPublish({...manual, ref:'refs/tags/main'}), false);
  assert.equal(shouldPublish({...manual, payload:{}}), false);
  assert.equal(shouldPublish({...manual, eventName:'pull_request'}), false);
  assert.equal(shouldPublish({eventName: 'schedule', payload: {}}), true);
});

test('repeat publication updates both reports, including an empty candidate shortlist', async t => {
  const stored = [];
  const github = mock();
  github.paginate = async (_, args) => args.labels === 'template-rating' ? [] : stored.filter(i => i.labels.includes(args.labels));
  github.rest.issues.create = async args => stored.push({...args, number: stored.length + 1, user: {type: 'Bot'}});
  github.rest.issues.update = async args => Object.assign(stored.find(i => i.number === args.issue_number), args);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-test-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  for (let run = 0; run < 2; run++) await reports({github, context: {repo}, now, directory, publish: true});
  assert.equal(stored.length, 2);
  assert.match(stored[1].body, /No matching templates/);
});

test('tracking rechecks current labels and does not process removed rating labels', async () => {
  const github = mock([issue('A', 5, {labels: []})]);
  await track({github, context: {repo, payload: {issue: {number: 1}}}});
  assert.deepEqual(github.calls.map(([name]) => name), ['get']);
});

test('tracking corrects rating labels and propagates permission failures', async () => {
  const github = mock([issue('A', 4, {labels: [{name: 'template-rating'}, {name: 'rating-1-star'}]})]);
  github.rest.issues.removeLabel = async () => { throw Object.assign(new Error('Forbidden'), {status: 403}); };
  await assert.rejects(track({github, context: {repo, payload: {issue: {number: 1}}}}), /Forbidden/);
});

// Synthetic GitHub issue bodies. The text after the feedback heading is opaque.
const currentExample = `### Template (optional)

Sample A

### Your rating (optional)

Good

### Feedback (optional)

SYNTHETIC_NOTE_ONLY`;
const ratingOnly = choice => `### Your rating (optional)\n\n${choice}`;
const currentIssue = body => issue('unused', 1, {body});
const legacyExample = `### Template Name

Sample A

### Overall Rating

⭐⭐⭐⭐⭐ (5 stars) - Excellent`;

test('current fixture matches checked-in form and its five optional dropdown choices', () => {
  const form = fs.readFileSync(path.join(__dirname, '../.github/ISSUE_TEMPLATE/template-rating.yml'), 'utf8');
  const headings = [...currentExample.matchAll(/^### (.+)$/gm)].map(m => m[1]);
  assert.deepEqual([...form.matchAll(/^      label: (.+)$/gm)].map(m => m[1]), headings);
  assert.deepEqual([...form.matchAll(/^        - (.+)$/gm)].map(m => m[1]), ['Excellent', 'Good', 'Fair', 'Poor', 'Not sure']);
  assert.doesNotMatch(form, /^\s*(?:required: true|default:)/m);
  for (const choice of ['Excellent', 'Good', 'Fair', 'Poor', 'Not sure']) {
    const parsed = parseRating(currentIssue(currentExample.replace('Good', choice).replaceAll('\n', '\r\n')));
    assert.equal(parsed.kind, choice === 'Not sure' ? 'unsure' : 'categorical');
    assert.equal(parsed.choice, choice);
    assert.equal(parsed.stars, null);
    assert.equal(parsed.name, 'Sample A');
  }
});

test('recognizes omissions and arbitrary Markdown in feedback without inferring a rating', () => {
  const fixtures = [
    [ratingOnly('Good'), 'categorical'],
    [currentExample.replace('Sample A', '_No response_'), 'categorical'],
    [ratingOnly('Not sure'), 'unsure'],
    ['### Feedback (optional)\n\nSynthetic feedback.\n\n' + ratingOnly('Poor'), 'feedback'],
    [currentExample.replace('Good', '_No response_'), 'feedback'],
    ['### Template (optional)\n\nSample A', 'templateOnly'],
    [currentExample.replace('Sample A', '').replace('Good', '').replace('SYNTHETIC_NOTE_ONLY', '_No response_'), 'empty'],
    [ratingOnly('_No response_'), 'empty'],
    [ratingOnly('None'), 'empty'],
    [currentExample.replace('Sample A', '_No response_').replace('Good', 'None'), 'feedback'],
    [currentExample.replace('Good', 'None').replace('SYNTHETIC_NOTE_ONLY', '_No response_'), 'templateOnly'],
    [ratingOnly('Very Good'), 'malformed'],
    [ratingOnly('4'), 'malformed'],
    [ratingOnly('Good\nPoor'), 'malformed'],
    [ratingOnly('Good') + '\n' + ratingOnly('Poor'), 'malformed'],
    [currentExample.replace('### Your rating', '### Template (optional)\nSample B\n### Your rating'), 'malformed'],
    [legacyExample + '\n' + ratingOnly('Excellent'), 'malformed'],
    [legacyExample.replace('(5 stars)', '(4 stars)'), 'malformed'],
    ['Unstructured synthetic body', 'malformed'],
  ];
  for (const [body, kind] of fixtures) assert.equal(parseRating(currentIssue(body)).kind, kind, body);
  const quotedForm = legacyExample + '\n### 🎉 What Works Well\n' + currentExample;
  assert.equal(parseRating(currentIssue(quotedForm)).stars, 5);
  const quotedStars = '### Template Name\nSample A\n### 🎉 What Works Well\n### Overall Rating\n⭐ (1 star)';
  assert.equal(parseRating(currentIssue(quotedStars)).kind, 'malformed');
  const freeText = currentExample + '\n' + legacyExample + '\n' + ratingOnly('Poor');
  assert.equal(parseRating(currentIssue(freeText)).choice, 'Good');
});

test('mixed local preview reconciles intake and keeps both reports and bases disjoint', async t => {
  const sample = [
    currentExample, ratingOnly('Excellent'), ratingOnly('Good'), ratingOnly('Fair'), ratingOnly('Poor'),
    ratingOnly('Not sure'), '### Feedback (optional)\nSYNTHETIC_NOTE_ONLY',
    '### Template (optional)\nSample A', ratingOnly('None'), ratingOnly('Other'),
    legacyExample, body('Sample A', 3),
  ].map(currentIssue);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mixed-preview-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const github = mock(sample);
  const stats = await reports({github, context: {repo}, now, directory, publish: false});
  assert.deepEqual(stats.intake, {categorical: 5, numeric: 2, unsure: 1, feedback: 1, templateOnly: 1, empty: 1, malformed: 1});
  assert.equal(Object.values(stats.intake).reduce((a, b) => a + b), stats.submitted);
  assert.equal(stats.submitted, 12);
  assert.equal(stats.unattributed, 4);
  assert.equal(stats.average, 4);
  assert.equal(stats.categories.get('Effectiveness'), 1);
  assert.equal(stats.segments.get('Not provided'), 1);
  assert.equal(stats.projects.get('Not provided'), 2);
  const report = fs.readFileSync(path.join(directory, 'ratings.md'), 'utf8');
  const candidates = fs.readFileSync(path.join(directory, 'candidates.md'), 'utf8');
  assert.match(report, /\| Good \| 2 \| 40\.0% \|/);
  assert.match(report, /\| 5 \| 1 \| 50\.0% \|/);
  assert.match(report, /\| Effectiveness \| 1 \| 50\.0% \|/);
  assert.match(report, /\| Sample A \| 2 \| 4\.00 \|/);
  assert.doesNotMatch(report + candidates, /SYNTHETIC_NOTE_ONLY/);
  assert.match(candidates, /No matching templates/);
  assert.doesNotMatch(candidates, /Sample A/);
  assert.deepEqual(github.calls.map(([method]) => method), ['paginate']);
  assert.equal(github.calls[0][1].labels, 'template-rating');
});

test('an empty cohort has no percentage or average, including when other feedback exists', () => {
  for (const sample of [[], [ratingOnly('Not sure')], ['### Feedback (optional)\nSynthetic text']]) {
    const report = render(aggregate(sample.map(currentIssue), now));
    assert.match(report, /\| Good \| 0 \| N\/A \|/);
    assert.match(report, /\| 5 \| 0 \| N\/A \|/);
    assert.match(report, /Legacy star average: N\/A/);
    assert.doesNotMatch(report, /NaN|Infinity/);
  }
  const onlyChoices = render(aggregate([currentIssue(ratingOnly('Good'))], now));
  assert.match(onlyChoices, /\| Good \| 1 \| 100\.0% \|/);
  assert.match(onlyChoices, /Legacy star average: N\/A/);
});

test('current-form events preserve the receipt and clear obsolete analytics labels on edits', async () => {
  for (const [body, desired] of [
    [currentExample, ['analytics-tracked']], [ratingOnly('Not sure'), []],
    ['### Feedback (optional)\nSYNTHETIC_NOTE_ONLY', []], [ratingOnly('_No response_'), []],
    [ratingOnly('Unknown'), ['analytics-invalid']],
  ]) {
    const context = {repo, payload: {issue: {number: 1}}};
    const fresh = mock([currentIssue(body)], [{id: 5, user: {type: 'Bot'}, body: '## Submission received'}]);
    await track({github: fresh, context});
    assert.ok(!fresh.calls.some(([name]) => ['createComment', 'updateComment'].includes(name)));
    assert.deepEqual(fresh.calls.filter(([name]) => name === 'addLabels').flatMap(([,a]) => a.labels), desired);
    const labels = ['type:operational', 'community-feedback', 'template-rating', 'rating-5-star', 'analytics-tracked', 'analytics-invalid'];
    const edited = mock([{...currentIssue(body), labels: labels.map(name => ({name}))}],
      [{id: 5, user: {type: 'Bot'}, body: '## Submission received'},
       {id: 42, user: {type: 'Bot'}, body: '<!-- template-analytics:rating -->'}]);
    await track({github: edited, context});
    const updates = edited.calls.filter(([name]) => name === 'updateComment');
    assert.equal(updates.length, 1);
    assert.equal(updates[0][1].comment_id, 42);
    assert.doesNotMatch(updates[0][1].body, /SYNTHETIC_NOTE_ONLY|Template Name|\/ 5/);
    const removed = edited.calls.filter(([name]) => name === 'removeLabel').map(([,a]) => a.name);
    assert.deepEqual(removed, labels.slice(3).filter(name => !desired.includes(name)));
  }
});

test('workflow dispatch has fixed preview and publication entry points with scoped permissions', () => {
  const readWorkflow = name => fs.readFileSync(path.join(__dirname, '../.github/workflows', name), 'utf8');
  const workflow = readWorkflow('template-analytics.yml');
  const manual = readWorkflow('publish-template-analytics.yml');
  const block = (source, name) => {
    const start = source.indexOf('\n  ' + name + ':\n');
    assert.notEqual(start, -1, 'missing separate ' + name + ' job');
    const rest = source.slice(start + name.length + 5);
    const next = rest.search(/\n  [a-z][a-z0-9-]*:\n/);
    return next === -1 ? rest : rest.slice(0, next);
  };
  for (const source of [workflow, manual]) {
    assert.match(source, /workflow_dispatch:\s*\n(?:  pull_request:|\npermissions:)/);
    assert.doesNotMatch(source, /github\.event\.inputs|inputs:|inputs\.preview/);
    assert.match(source, /permissions:\s*\n  contents: read/);
  }
  const preview = block(workflow, 'preview-analytics-report');
  const scheduled = block(workflow, 'generate-analytics-report');
  const control = block(manual, 'test-analytics');
  const publish = block(manual, 'publish-analytics-report');
  assert.match(preview, /if: github\.event_name == 'workflow_dispatch'/);
  assert.match(preview, /permissions:\s*\n\s*contents: read\s*\n\s*issues: read/);
  assert.doesNotMatch(preview, /issues: write|publish: true/);
  assert.match(preview, /reports\(\{github, context, publish: false\}\)/);
  assert.match(scheduled, /if: github\.event_name == 'schedule'/);
  assert.match(control, /Require reviewed default branch before publication/);
  assert.doesNotMatch(control, /issues: write/);
  assert.match(control, /exit 2/);
  assert.match(publish, /needs: test-analytics/);
  assert.match(publish, /github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
  assert.match(manual, /group: template-analytics-reports/);
  assert.match(workflow, /publish-template-analytics\.yml/);
  for (const job of [scheduled,publish]) {
    assert.match(job, /permissions:\s*\n\s*contents: read\s*\n\s*issues: write/);
    assert.match(job, /if \(!analytics\.shouldPublish\(context\)\) throw/);
    assert.match(job, /reports\(\{github, context, publish: true\}\)/);
  }
  for (const job of [preview,scheduled,publish]) {
    assert.match(job, /name: template-analytics-reports/);
    assert.match(job, /path: analytics-reports\/\*\.md/);
    assert.match(job, /persist-credentials: false/);
  }
});
