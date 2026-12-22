import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  GUIDED_TEMPLATES, MAX_QUERY_TERMS, SHARD_COUNT, isSafeResultHref, makeSnippet, parseQuery, rankDocuments, shardOf
} from '../scripts/lib/site-search-core.mjs';
import { buildSearchIndex, markdownToText } from '../scripts/lib/site-search-index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = name => JSON.parse(fs.readFileSync(new URL(`../docs/site/tests/fixtures/${name}`, import.meta.url)));
const frozen = fixture('search-manifest-frozen.json');
const locked = fixture('search-locked-queries.json');
const { meta, files, content } = buildSearchIndex(root);
const shards = Array.from({ length: SHARD_COUNT }, (_, i) => JSON.parse(files.get(`${meta.version}/p${i}.json`)));
const lookup = key => {
  const shard = shards[shardOf(key)];
  return Object.hasOwn(shard, key) ? shard[key] : undefined;
};
const top = (query, limit = 5) => rankDocuments(parseQuery(query), lookup, meta.docs).slice(0, limit).map(hit => hit.doc.id);

test('index covers exactly the approved 190-source manifest (150 catalog + 40 guides)', () => {
  const actual = meta.docs.map(doc => [doc.id, doc.path]);
  const expected = frozen.sources.map(source => [source.id, source.path]);
  assert.deepEqual(actual, expected, 'Search scope changed; update the frozen manifest only with an approved scope decision (#1559)');
  assert.equal(meta.docs.filter(doc => doc.kind === 'template').length, 150);
  assert.equal(meta.docs.filter(doc => doc.kind === 'guide').length, 40);
});

test('every result destination is a canonical site preview or a revision-pinned guide source', () => {
  for (const doc of meta.docs) {
    assert.ok(isSafeResultHref(doc.href), doc.href);
    if (doc.kind === 'template') {
      assert.equal(doc.href, `/pm-tools-templates/templates/${doc.id}/`);
    } else {
      assert.equal(doc.href, `https://github.com/mirichard/pm-tools-templates/blob/${meta.revision}/${doc.path}`);
      assert.ok(fs.existsSync(new URL(`../${doc.path}`, import.meta.url)), doc.path);
    }
  }
  for (const unsafe of ['javascript:alert(1)', '//evil.example/x', '/pm-tools-templates/templates/../x/',
    'https://github.com/mirichard/pm-tools-templates/blob/main/README.md', '/pm-tools-templates/templates/a b/']) {
    assert.equal(isSafeResultHref(unsafe), false, unsafe);
  }
});

test('locked #1559 fixtures meet the approved relevance gate', () => {
  const answerable = locked.queries.filter(q => q.primary);
  const failures = [];
  for (const q of locked.queries) {
    const results = top(q.query);
    const pass = q.primary ? results.includes(q.primary) : results.length === 0;
    if (!pass) failures.push(`${q.key} ${q.query}: ${results.join(', ')}`);
  }
  const answered = answerable.filter(q => top(q.query).includes(q.primary)).length;
  assert.equal(answerable.length, 27);
  assert.ok(answered >= 26, `top-5 successes ${answered}/27\n${failures.join('\n')}`);
  for (const key of locked.critical) {
    assert.ok(!failures.some(line => line.startsWith(`${key} `)), `critical fixture failed: ${failures.join('\n')}`);
  }
  assert.ok(!failures.some(line => line.startsWith('N')), `negative fixture returned results: ${failures.join('\n')}`);
});

test('phrase-aware ranking fixes the B03 defect on development queries outside the locked set', () => {
  // Predeclared development examples (not in the locked fixture set) used to validate the
  // adjacent-pair bonus; the pre-fix ranking missed "objectives and key results" and B03.
  const development = [
    ['change request impact assessment', 'change_request_template'],
    ['lessons learned project closure', 'project_closure_report_template'],
    ['disaster recovery plan', 'disaster_recovery_template'],
    ['daily standup', 'daily-standup-template'],
    ['earned value', 'evm-dashboard-template'],
    ['objectives and key results', 'okr-template'],
    ['lean canvas', 'lean-canvas-template'],
    ['incident response', 'incident_response_template']
  ];
  for (const [query, id] of development) assert.ok(top(query).includes(id), `${query}: ${top(query).join(', ')}`);
  assert.ok(top('information needs communication method frequency').includes('stakeholder-register-template'));
});

test('ranking requires every query word, is deterministic and tolerates prototype-like terms', () => {
  assert.deepEqual(top('project charter', 50), top('PROJECT   charter!!', 50));
  assert.deepEqual(top('ｐｒｏｊｅｃｔ charter', 50), top('project charter', 50));
  for (const query of ['constructor', '__proto__ toString', 'hasOwnProperty valueOf']) assert.doesNotThrow(() => top(query));
  assert.deepEqual(top(''), []);
  assert.deepEqual(top('!!! ---'), []);
  assert.equal(parseQuery(Array.from({ length: 50 }, (_, i) => `w${i}`).join(' ')).terms.length, MAX_QUERY_TERMS);
  const all = rankDocuments(parseQuery('risk mitigation'), lookup, meta.docs);
  for (const hit of all) {
    const text = [content[hit.index], hit.doc.title, hit.doc.description, hit.doc.tags.join(' ')].join(' ').toLowerCase();
    assert.ok(text.includes('risk') && text.includes('mitigation'), hit.doc.id);
  }
  for (let i = 1; i < all.length; i++) {
    assert.ok(all[i - 1].score > all[i].score || (all[i - 1].score === all[i].score && all[i - 1].doc.id < all[i].doc.id));
  }
});

test('snippets are plain-text segments around matches and never carry markup', () => {
  const segments = makeSnippet('Intro <img src=x onerror=alert(1)> the Risk owner tracks mitigation plans.', ['risk', 'mitigation']);
  assert.deepEqual(segments.filter(s => s.match).map(s => s.text), ['Risk', 'mitigation']);
  assert.ok(segments.every(s => typeof s.text === 'string' && Object.keys(s).sort().join() === 'match,text'));
  assert.deepEqual(makeSnippet('nothing here', ['absent']), []);
  const long = `${'alpha '.repeat(200)}needle ${'omega '.repeat(200)}`;
  const window = makeSnippet(long, ['needle']);
  assert.equal(window[0].text, '…');
  assert.equal(window.at(-1).text, '…');
  assert.ok(window.map(s => s.text).join('').length < 260);
  const text = markdownToText('# Title\n<script>alert(1)</script>\n| a | b |\n|---|---|\n[link](javascript:x) **bold**');
  assert.ok(!/[<>]/.test(text), text);
  assert.ok(!text.includes('javascript:'), text);
  assert.ok(content.every(body => !/<script/i.test(body)));
});

test('index is sharded with no monolithic payload and a content-addressed version', () => {
  const gz = name => gzipSync(files.get(name)).length;
  assert.match(meta.version, /^[0-9a-f]{16}$/);
  assert.equal([...files.keys()].filter(name => name.startsWith(`${meta.version}/p`)).length, SHARD_COUNT);
  assert.equal([...files.keys()].filter(name => name.startsWith(`${meta.version}/c`)).length, meta.docs.length);
  assert.ok(gz('meta.json') < 16 * 1024, `meta gzip ${gz('meta.json')}`);
  for (const name of files.keys()) assert.ok(gz(name) < 64 * 1024, `${name} gzip ${gz(name)}`);
  const firstQuery = new Set([...parseQuery('information needs communication method frequency').terms,
    ...parseQuery('information needs communication method frequency').pairs].map(shardOf));
  const initial = gz('meta.json') + [...firstQuery].reduce((sum, i) => sum + gz(`${meta.version}/p${i}.json`), 0);
  assert.ok(initial < 300 * 1024, `initial query transfer ${initial}`);
});

test('Project Charter handoff metadata matches the #1561 selection contract', () => {
  assert.deepEqual(GUIDED_TEMPLATES, { project_charter_template: 'project-charter' });
  const charter = meta.docs.find(doc => doc.id === 'project_charter_template');
  assert.equal(charter.guided, 'project-charter');
  assert.equal(meta.docs.filter(doc => doc.guided).length, 1);
  assert.equal(top('Project Charter Template')[0], 'project_charter_template');
});

test('natural-language questions find the guided charter without requiring question words', () => {
  for (const query of ['how do I start a project charter', 'how do i create a project charter', 'start a project charter']) {
    assert.ok(top(query).includes('project_charter_template'), query);
  }
  assert.ok(top('how to write a risk register').includes('risk-register-template'));
  const parsed = parseQuery('How do I start a Project Charter?');
  assert.deepEqual(parsed.required, ['project', 'charter']);
  assert.deepEqual(parsed.terms, ['how', 'do', 'i', 'start', 'a', 'project', 'charter']);
  // Content words stay mandatory, and a query of only optional words still requires all of them.
  assert.deepEqual(top('how do I start a zzqnoneword'), []);
  assert.deepEqual(parseQuery('how to').required, ['how', 'to']);
  const hits = rankDocuments(parseQuery('how do I start a project charter'), lookup, meta.docs);
  for (const hit of hits) {
    const text = [content[hit.index], hit.doc.title, hit.doc.description, hit.doc.tags.join(' ')].join(' ').toLowerCase();
    assert.ok(text.includes('project') && text.includes('charter'), hit.doc.id);
  }
});

test('prototype-named terms are indexed as plain postings without touching Object.prototype', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-proto-'));
  try {
    fs.mkdirSync(path.join(dir, 'templates'));
    fs.writeFileSync(path.join(dir, 'templates/templates.json'), JSON.stringify({ templates: [] }));
    fs.writeFileSync(path.join(dir, 'README.md'), '# Guide\n\nconstructor toString hasOwnProperty valueOf\n');
    const run = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
    run('init', '-q');
    run('add', '.');
    run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'fixture');
    const built = buildSearchIndex(dir);
    const parsed = Array.from({ length: SHARD_COUNT }, (_, i) => JSON.parse(built.files.get(`${built.meta.version}/p${i}.json`)));
    for (const term of ['constructor', 'tostring', 'hasownproperty', 'valueof', 'constructor tostring']) {
      const shard = parsed[shardOf(term)];
      assert.ok(Object.hasOwn(shard, term), `${term} must be an own posting key`);
      assert.ok(Array.isArray(shard[term]) && shard[term].length === 2 && shard[term][0] === 0, `${term} must post document 0 once`);
    }
    assert.equal(Object.hasOwn(Object.prototype, 'tostring'), false);
    assert.equal(typeof Object.prototype.constructor, 'function');
    assert.equal(Object.prototype.toString.call([]), '[object Array]');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
