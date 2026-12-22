import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';

const source = fs.readFileSync('tools/template-generator-cli/src/ecosystem-gateway.js', 'utf8');
const context = { module: { exports: {} }, __dirname: path.resolve('tools/template-generator-cli/src'), process, console,
  require(name) {
    if (name === 'path') return path;
    if (['fs-extra', 'chalk', 'ora'].includes(name)) return {};
    throw new Error(`Unexpected dependency call: ${name}`);
  },
};
vm.runInNewContext(source, context);
const { EcosystemGateway, AIInsightsConnector } = context.module.exports;

test('withdrawn AI is unavailable even when its old files or service might exist', async () => {
  const result = await EcosystemGateway.prototype.checkAIInsightsAvailable.call({});
  assert.equal(result.available, false);
  // A withdrawn capability must not resolve or inspect a caller-supplied path.
  const poisonedRoot = { toString() { throw new Error('unused repository path'); } };
  const connector = new AIInsightsConnector(poisonedRoot);
  assert.equal(await connector.checkAIServiceAvailable(), false);
  const insights = await connector.getProjectIntelligence({ teamSize: 5 });
  assert.equal(insights.available, false);
  assert.equal(insights.aiConfidence, null);
  assert.equal(insights.riskPredictions.length, 0);
});

test('container withdrawal gate passes absence and rejects restored tracked files', () => {
  const workflow = fs.readFileSync('.github/workflows/container-scan.yml', 'utf8');
  const script = workflow.split('        run: |\n')[1].split('\n').map(line => line.replace(/^          /, '')).join('\n');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-withdrawal-'));
  try {
    execFileSync('git', ['init', '-q', directory]);
    assert.equal(spawnSync('bash', ['-e', '-c', script], { cwd: directory }).status, 0);
    fs.mkdirSync(path.join(directory, 'ai-insights'));
    fs.writeFileSync(path.join(directory, 'ai-insights/Dockerfile'), 'FROM scratch\n');
    execFileSync('git', ['add', 'ai-insights'], { cwd: directory });
    assert.equal(spawnSync('bash', ['-e', '-c', script], { cwd: directory }).status, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('recovery and planning UAT accept only loopback origins before opening a browser page', async () => {
  const {localUatOrigin,newUatPage} = await import('../ai-insights/scripts/uat-browser-boundary.cjs');
  assert.equal(localUatOrigin(), 'http://127.0.0.1:3101');
  for (const [input,expected] of [
    ['http://localhost:3101/', 'http://localhost:3101'],
    ['http://[::1]:3101', 'http://[::1]:3101'],
    ['https://127.0.0.1:443', 'https://127.0.0.1']
  ]) assert.equal(localUatOrigin(input),expected);
  for (const invalid of ['https://example.com','http://localhost.evil.test','http://127.0.0.1@evil.test',
    'file:///etc/passwd','data:text/html,hello','http://user:pass@localhost','http://localhost/path',
    'http://localhost?x=1','http://localhost#x','http://127.1','http://2130706433','http://localhost:0',
    'http://localhost:99999','http://localhost\\evil.test','http://localhost\n','']) {
    assert.throws(()=>newUatPage({newPage(){throw Error('unexpected browser call');}},invalid,{}),
      /UAT_BASE_URL|Invalid URL/, invalid);
  }
  let options;
  const page = {};
  const browser = {newPage(value){options=value;return page;}};
  assert.equal(await newUatPage(browser,'http://127.0.0.1:3111',{width:800,height:600}),page);
  assert.deepEqual(options,{baseURL:'http://127.0.0.1:3111',viewport:{width:800,height:600},serviceWorkers:'block'});
});
