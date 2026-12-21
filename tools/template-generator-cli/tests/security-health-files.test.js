const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { sampleMarkdown, inspectAnalytics } = require('../src/health-file-checks');

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'health-files-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'repo');
  fs.mkdirSync(root);
  return { temp, root };
}

test('Markdown samples do not parse filenames as shell words or read linked outside files', t => {
  const { temp, root } = fixture(t);
  const outside = path.join(temp, 'outside.md');
  fs.writeFileSync(outside, 'http synthetic marker');
  const nested = path.join(root, 'split ', outside.slice(1));
  fs.mkdirSync(path.dirname(nested), { recursive: true });
  fs.writeFileSync(nested, 'no link');
  fs.symlinkSync(outside, path.join(root, 'linked.md'));
  fs.linkSync(outside, path.join(root, 'hard.md'));
  fs.writeFileSync(path.join(root, 'ordinary file.md'), 'https://example.com');
  assert.deepEqual(sampleMarkdown(root, 10), { templatesAccessed: 2, filesWithLinks: 1 });
});

test('Markdown sampling excludes oversized input and respects the sample limit', t => {
  const { root } = fixture(t);
  fs.writeFileSync(path.join(root, 'huge.md'), 'x'.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(path.join(root, 'normal.md'), 'http');
  assert.deepEqual(sampleMarkdown(root, 1), { templatesAccessed: 1, filesWithLinks: 1 });
});

test('analytics counts legitimate JSON and rejects linked or malformed inputs', t => {
  const { temp, root } = fixture(t);
  assert.deepEqual(inspectAnalytics(root), { status: 'no_data' });
  const analytics = path.join(root, 'analytics');
  fs.mkdirSync(analytics);
  const outside = path.join(temp, 'outside.json');
  fs.writeFileSync(outside, '{}');
  fs.writeFileSync(path.join(analytics, 'valid.json'), '{}');
  fs.writeFileSync(path.join(analytics, 'bad.json'), '{');
  fs.symlinkSync(outside, path.join(analytics, 'linked.json'));
  fs.linkSync(outside, path.join(analytics, 'hard.json'));
  assert.deepEqual(inspectAnalytics(root), { totalFiles: 4, validFiles: 1, corruptFiles: 3, integrity: 'degraded' });
});

test('analytics rejects a redirected data directory', t => {
  const { temp, root } = fixture(t);
  fs.mkdirSync(path.join(temp, 'outside'));
  fs.symlinkSync(path.join(temp, 'outside'), path.join(root, 'analytics'), 'dir');
  assert.throws(() => inspectAnalytics(root), /Unsafe analytics directory/);
});
