const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { generate } = require('../scripts/generate-template-index.js');
const { loadSiteTemplates } = require('../scripts/lib/site-template-catalog.mjs');

const root = path.resolve(__dirname, '..');
const list = require('../templates/templates.json').templates;

test('browser, source and index identities match exactly', () => {
  const expected = list.map(t => [t.id, t.canonical_path || t.path]);
  assert.equal(generate(root, true), expected.length);
  assert.deepEqual(loadSiteTemplates(root).map(t => [t.id, t.path]), expected);
  const index = fs.readFileSync(path.join(root, 'TEMPLATE_INDEX.md'), 'utf8');
  assert.deepEqual([...index.matchAll(/^\| \[.+?\]\(([^)]+)\).*\| `([\w-]+)` \|$/gm)].map(m => [m[2],m[1]]), expected);
  for (const id of ['benefits-review-template', 'benefits-variance-analysis-template', 'benefits-register-lightweight', 'post-implementation-review-template']) {
    assert.ok(list.some(t => t.id === id));
  }
});

test('deterministic generation and negative fixtures', t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'inventory-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ['README.md', 'TEMPLATE_INDEX.md', 'templates/templates.json', 'meta/domain-mapping.json',
    'meta/domain-review-decisions.json', ...list.map(item => item.canonical_path || item.path)]) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  const file = path.join(dir, 'templates/templates.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const base = fs.readFileSync(file, 'utf8');
  const outputs = () => ['README.md','TEMPLATE_INDEX.md','templates/templates.json'].map(f => fs.readFileSync(path.join(dir, f), 'utf8'));
  const before = outputs();
  for (const [label, alter] of [
    ['id', d => { d.templates[0].id = 'invalid id'; }],
    ['duplicate', d => { d.templates.push(d.templates[0]); }],
    ['path', d => { d.templates[0].path = 'templates/missing.md'; }],
    ['description', d => { d.templates[0].description = d.templates[1].description; }],
    ['tags', d => { d.templates[0].tags = ['']; }],
    ['task', d => { d.templates[0].task = 'none'; }],
    ['count', d => { d.totalTemplates++; }]
  ]) {
    const data = read();
    alter(data);
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    assert.throws(() => generate(dir, true), undefined, label);
    fs.writeFileSync(file, base);
  }
  fs.writeFileSync(path.join(dir, 'TEMPLATE_INDEX.md'), '# Stale');
  assert.throws(() => generate(dir, true), /Catalog drift/);
  generate(dir, false);
  assert.deepEqual(outputs(), before);
  const readme = path.join(dir, 'README.md');
  fs.writeFileSync(readme, before[0].replace(/\d+ templates across/, '999 templates across'));
  assert.throws(() => generate(dir, true), /Catalog drift/);
  generate(dir, false);
  assert.deepEqual(outputs(), before);
  generate(dir, false);
  assert.deepEqual(outputs(), before);
});
