import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = process.env.SHELL_SECURITY_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-security-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const repo = path.join(temp, 'repo');
  fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(source, 'check-links.sh'), path.join(repo, 'check-links.sh'));
  fs.copyFileSync(path.join(source, 'scripts', 'workflow-error-analyzer.sh'), path.join(repo, 'scripts', 'workflow-error-analyzer.sh'));
  return { temp, repo };
}

function report(repo) {
  const name = fs.readdirSync(repo).find(n => /^link-check-report-.*\.txt$/.test(n));
  assert.ok(name, 'link report missing');
  return fs.readFileSync(path.join(repo, name), 'utf8');
}

test('link checker counts links and readmes accurately, including spaced paths and final lines', t => {
  const { repo } = fixture(t);
  fs.mkdirSync(path.join(repo, 'directory with spaces'));
  fs.writeFileSync(path.join(repo, 'target.md'), '# Target');
  fs.writeFileSync(path.join(repo, 'README.md'), '[valid](target.md) [external](https://example.com)\nNo links here\n[anchor](#here)');
  fs.writeFileSync(path.join(repo, 'directory with spaces', 'README.md'), '[relative](../target.md)');
  const result = spawnSync('bash', ['check-links.sh'], { cwd: repo, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(report(repo), /README files processed: 2\nTotal links checked: 2\nWorking links: 2\nBroken links: 0/);
});

test('link checker finishes and reports both existing and absent targets', t => {
  const { repo } = fixture(t);
  fs.writeFileSync(path.join(repo, 'target.md'), '# Target');
  fs.writeFileSync(path.join(repo, 'README.md'), '[missing](absent/path.md) [valid](target.md)\n[again](target.md)');
  const result = spawnSync('bash', ['check-links.sh'], { cwd: repo, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 1, result.stderr);
  const details = report(repo);
  assert.match(details, /Total links checked: 3\nWorking links: 2\nBroken links: 1/);
  assert.match(details, /absent\/path\.md/);
});

test('link checker blocks repository escapes and symbolic-link paths without probing the outside directory', t => {
  if (process.platform === 'win32') return;
  const { temp, repo } = fixture(t);
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'sentinel.md'), 'synthetic outside content');
  fs.symlinkSync(outside, path.join(repo, 'redirect'));
  fs.writeFileSync(path.join(repo, 'README.md'), '[escape](../outside/sentinel.md)\n[redirect](redirect/sentinel.md)\n');
  const result = spawnSync('bash', ['check-links.sh'], { cwd: repo, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 1, result.stderr);
  assert.match(report(repo), /Total links checked: 2\nWorking links: 0\nBroken links: 2/);
  assert.match(report(repo), /blocked unsafe path/);
  assert.deepEqual(fs.readdirSync(outside), ['sentinel.md']);
});

test('workflow analyzer treats unusual filenames as Python data and renders invalid YAML errors', t => {
  const { temp, repo } = fixture(t);
  const deps = spawnSync('python3', ['-c', 'import yaml'], { encoding: 'utf8' });
  assert.equal(deps.status, 0, 'workflow analyzer requires Python with PyYAML');
  const bin = path.join(temp, 'bin');
  const workflows = path.join(repo, '.github', 'workflows');
  fs.mkdirSync(bin);
  fs.mkdirSync(workflows, { recursive: true });
  fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\nprintf "%s\\n" "[]"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(workflows, 'ordinary.yml'), 'name: ordinary\n');
  fs.writeFileSync(path.join(workflows, 'invalid.yml'), 'name: [\n');
  fs.writeFileSync(path.join(workflows, 'evil'), 'name: synthetic\n');
  // Harmless fixture: direct interpolation would execute this marker write
  // from the filename. Passing the filename as argv must never do so.
  const unusual = "evil')); open('marker','w').write('unexpected'); #.yml";
  fs.writeFileSync(path.join(workflows, unusual), 'name: safe\n');
  if (process.platform !== 'win32') {
    const outside = path.join(temp, 'outside.yml');
    fs.writeFileSync(outside, 'name: outside\n');
    fs.symlinkSync(outside, path.join(workflows, 'linked.yml'));
  }
  const result = spawnSync('bash', ['scripts/workflow-error-analyzer.sh'], {
    cwd: repo, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(repo, 'marker')), false, 'filename executed Python code');
  const logDir = path.join(repo, 'workflow-analysis-logs');
  const logFiles = fs.readdirSync(logDir);
  assert.equal(logFiles.length, 1);
  const log = fs.readFileSync(path.join(logDir, logFiles[0]), 'utf8');
  const escaped = unusual.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(log, new RegExp('### ' + escaped + '\\n- ✅ YAML syntax: Valid'));
  assert.match(log, /### invalid\.yml\n- ❌ YAML syntax: Invalid\n```/);
  assert.match(log, /yaml\.(parser|scanner)\./);
  assert.doesNotMatch(log, /### linked\.yml/);
});
