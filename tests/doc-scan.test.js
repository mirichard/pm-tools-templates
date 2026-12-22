const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const scanner = path.join(repoRoot, 'scripts', 'doc-scan.js');

function fixture(files, setup) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-scan-'));
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  if (setup) setup(root);
  return root;
}

function run(root, env = {}) {
  const result = spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
  const statsPath = path.join(root, 'scan-stats.json');
  const sarifPath = path.join(root, 'doc-scan.sarif');
  return {
    ...result,
    stats: fs.existsSync(statsPath) ? JSON.parse(fs.readFileSync(statsPath, 'utf8')) : null,
    sarif: fs.existsSync(sarifPath) ? JSON.parse(fs.readFileSync(sarifPath, 'utf8')) : null
  };
}

function installOpenFailureHook(root, errorCode) {
  const hook = path.join(root, 'open-failure-hook.cjs');
  fs.writeFileSync(hook, `
    const fs = require('node:fs');
    const path = require('node:path');
    const originalOpenSync = fs.openSync;
    fs.openSync = function(filePath, ...args) {
      if (path.basename(String(filePath)) === 'guide.md') {
        const error = new Error('${errorCode} test failure');
        error.code = '${errorCode}';
        throw error;
      }
      return originalOpenSync.call(this, filePath, ...args);
    };
  `);
  return hook;
}

test('scans a known-safe source fixture and writes evidence', t => {
  const root = fixture({ 'guide.md': '# Project management template\nSafe guidance.\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stats.filesScanned, 1);
  assert.equal(result.stats.scanErrors, 0);
  assert.deepEqual(result.sarif.runs[0].results, []);
});

test('reports security findings with a deterministic exit', t => {
  const root = fixture({ 'guide.md': '# Project management template\nConnect to 192.168.1.42.\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root);
  assert.equal(result.status, 3, result.stderr || result.stdout);
  assert.equal(result.stats.securityIssues, 1);
  assert.equal(result.stats.relevanceIssues, 0);
  assert.equal(result.sarif.runs[0].results[0].ruleId, 'doc-sec-privateIP');
});

test('returns a mixed-findings exit when both classes are present', t => {
  const root = fixture({ 'notes.md': '# Notes\nConnect to 192.168.1.42.\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root);
  assert.equal(result.status, 4, result.stderr || result.stdout);
  assert.equal(result.stats.securityIssues, 1);
  assert.equal(result.stats.relevanceIssues, 1);
});

test('excludes generated test artifacts and file-shaped directories', t => {
  const root = fixture({
    'guide.md': '# Project management template\nSafe guidance.\n',
    'cypress/screenshots/generated.md': 'password=exposed\n'
  }, fixtureRoot => {
    fs.mkdirSync(path.join(fixtureRoot, 'cypress', 'screenshots', 'cross-browser.cy.js'));
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stats.filesScanned, 1);
  assert.doesNotMatch(result.stderr, /EISDIR|Error scanning/);
});

test('returns scanner-error exit for invalid scanner configuration', t => {
  const root = fixture({
    'guide.md': '# Project management template\nSafe guidance.\n',
    'doc-sec-allowlist.txt': '[invalid-regex'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Fatal error/);
  assert.equal(result.sarif, null);
});

test('skips a candidate that disappears before it can be opened', t => {
  const root = fixture({ 'guide.md': '# Project management template\nSafe guidance.\n' });
  const hook = installOpenFailureHook(root, 'ENOENT');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root, { NODE_OPTIONS: `--require=${hook}` });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stats.filesScanned, 0);
  assert.equal(result.stats.scanErrors, 0);
});

test('reports a non-ENOENT open failure as a scanner error', t => {
  const root = fixture({ 'guide.md': '# Project management template\nSafe guidance.\n' });
  const hook = installOpenFailureHook(root, 'EACCES');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = run(root, { NODE_OPTIONS: `--require=${hook}` });
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.equal(result.stats.filesScanned, 0);
  assert.equal(result.stats.scanErrors, 1);
  assert.match(result.stderr, /Error scanning guide\.md/);
});


test('security findings preserve positions but never copy matched credential values into reports', t => {
  const sample = 'synthetic-private-value';
  const root = fixture({ 'guide.md': '# Project management template\npassword=' + sample + '\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = run(root);
  assert.equal(result.status, 3, result.stderr || result.stdout);
  assert.equal(result.stats.securityIssues, 1);
  const finding = result.sarif.runs[0].results[0];
  assert.equal(finding.ruleId, 'doc-sec-credentials');
  assert.equal(finding.locations[0].physicalLocation.region.startLine, 2);
  assert.doesNotMatch(JSON.stringify(result.sarif) + result.stdout + result.stderr, new RegExp(sample));
});

test('a linked documentation file fails closed without reading outside the scan root', t => {
  const outside = fixture({ 'secret.md': '# Project management template\npassword=synthetic-private-value\n' });
  const root = fixture({}, directory => fs.symlinkSync(path.join(outside, 'secret.md'), path.join(directory, 'linked.md')));
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  const result = run(root);
  assert.equal(result.status, 1);
  assert.equal(result.stats.scanErrors, 1);
  assert.equal(result.stats.filesScanned, 0);
  assert.doesNotMatch(JSON.stringify(result.sarif), /synthetic-private-value/);
});

for (const output of ['scan-stats.json', 'doc-scan.sarif']) test('scanner refuses a linked ' + output, t => {
  const outside = fixture({ 'protected.txt': 'preserve' });
  const target = path.join(outside, 'protected.txt');
  const root = fixture({ 'guide.md': '# Project management template\nSafe guidance.\n' }, directory => fs.symlinkSync(target, path.join(directory, output)));
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  // Spawn directly because a refused linked report is deliberately not a JSON object.
  const result = spawnSync(process.execPath, [scanner], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(fs.readFileSync(target, 'utf8'), 'preserve');
});

test('configured allowlist has deterministic repeated-match behavior', t => {
  const root = fixture({
    'guide.md': '# Project management template\nConnect to 192.168.1.42.\nConnect to 192.168.1.42.\n',
    'doc-sec-allowlist.txt': '^192\\.168\\.1\\.42$\n'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = run(root);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stats.securityIssues, 0);
});

test('expensive configured blocklist fails closed within the scanner deadline', t => {
  const root = fixture({
    'guide.md': '# Project management template\n' + 'a'.repeat(600) + '!\n',
    'relevance-blocklist.txt': '(a+)+z\n'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [scanner], { cwd: root, encoding: 'utf8', timeout: 3000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr || result.stdout);
});

test('configured blocklist continues to support case-insensitive word-boundary expressions', t => {
  const root = fixture({
    'guide.md': '# Project management template\nFoo42 and foo43, not xfoo42.\n',
    'relevance-blocklist.txt': 'foo[0-9]+\n'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = run(root);
  assert.equal(result.status, 2, result.stderr || result.stdout);
  assert.equal(result.stats.relevanceIssues, 2);
  assert.equal(result.sarif.runs[0].results[0].locations[0].physicalLocation.region.startColumn, 1);
});

test('malformed configured regex does not disclose its input in errors', t => {
  const sentinel = 'synthetic-private-config';
  const root = fixture({ 'guide.md': '# Project management template\n', 'doc-sec-allowlist.txt': '[' + sentinel });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = run(root);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr + result.stdout, new RegExp(sentinel));
});
