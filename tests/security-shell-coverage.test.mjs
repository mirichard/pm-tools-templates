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

import { createRequire } from 'node:module';
const lifecycle = createRequire(import.meta.url)('../scripts/artifact-lifecycle.cjs');
const ARTIFACT_NOW = Date.parse('2026-12-22T12:00:00Z');
function artifact(id, name, ageDays, sizeMb = 10, now = ARTIFACT_NOW) {
  return {id, name, created_at: new Date(now - ageDays * 86400000).toISOString(), size_in_bytes: sizeMb * 1048576};
}
function artifactRequest(input = {}) {
  return lifecycle.normalizeRequest({action: 'cleanup', force_cleanup: true, ...input});
}
function authorization(request, plan, getArtifact, deleteArtifact, options = {}) {
  return {request, plan, getArtifact, deleteArtifact, eventName: 'workflow_dispatch',
    ref: 'refs/heads/main', defaultBranch: 'main', now: ARTIFACT_NOW, ...options};
}

test('artifact lifecycle keeps young artifacts and critical evidence through every requested scope', () => {
  const inventory = [
    artifact(1, 'young-large', 1, 200), artifact(2, 'young-test-results', 4, 1),
    artifact(3, 'security-sast-large-tests', 80, 200), artifact(4, 'release-production', 80),
    artifact(5, 'old-large', 40, 200), artifact(6, 'old-test-results', 40, 1),
    artifact(7, 'old-security-sast', 100), artifact(8, 'ordinary', 40),
    artifact(9, 'incident-evidence-large-test', 700, 500), artifact(10, 'semgrep-results-main', 89, 500),
    artifact(11, 'remediation-recovery-record', 700, 500),
    artifact(12, 'code-scanning-results-main', 51), artifact(13, 'git-secrets-scan', 51),
    artifact(14, 'secret-detection-main', 51), artifact(15, 'sbom-main', 51)
  ];
  for (const [scope, ids] of [
    ['all', [7,5,6,8]], ['expired', [7,5,6,8]], ['large', [5]], ['test', [6]]
  ]) {
    const plan = lifecycle.buildPlan(inventory, artifactRequest({cleanup_type: scope}), ARTIFACT_NOW);
    assert.deepEqual(plan.cleanup_candidates.map(item => item.id), ids);
    assert.equal(plan.summary_stats.total_artifacts, inventory.length);
  }
  const plan = lifecycle.buildPlan(inventory, artifactRequest({retention_days:90}), ARTIFACT_NOW);
  assert.deepEqual(plan.cleanup_candidates.map(item => item.id), [7]);
  assert.equal(lifecycle.buildPlan([], artifactRequest(), ARTIFACT_NOW).summary_stats.total_size_gb, 0);
  for (const input of [{retention_days:0}, {retention_days:'bad'}, {storage_limit_gb:-1}, {force_cleanup:'yes'}, {cleanup_type:'unknown'}]) {
    assert.throws(() => artifactRequest(input));
  }
});

test('artifact lifecycle rejects malformed creation timestamps in inventory, plan and live metadata before deletion', async () => {
  const request = artifactRequest();
  const valid = artifact(1,'ordinary-old',60);
  const plan = lifecycle.buildPlan([valid],request,ARTIFACT_NOW);
  for (const created_at of ['1','2026','2026-02-31T00:00:00Z','2026-01-01T24:00:00Z','2026-01-01T00:00:00','2026-01-01T00:00:00+00:00',null]) {
    const bad = {...valid,created_at};
    assert.throws(()=>lifecycle.buildPlan([bad],request,ARTIFACT_NOW));
    let calls = 0;
    let deletes = 0;
    const lookup = async () => {calls++; return bad;};
    const deleteFn = async () => {deletes++; throw new Error('unexpected delete');};
    const badPlan = {...plan,cleanup_candidates:[{...plan.cleanup_candidates[0],created_at}]};
    await assert.rejects(lifecycle.executeCleanup(authorization(request,badPlan,lookup,deleteFn)));
    assert.equal(calls,0);
    const result = await lifecycle.executeCleanup(authorization(request,plan,lookup,deleteFn));
    assert.equal(calls,1);
    assert.equal(result.failed,1);
    assert.equal(result.successful,0);
    assert.equal(deletes,0);
  }
  for(const created_at of ['2026-01-01T00:00:00Z','2026-01-01T00:00:00.1Z','2026-01-01T00:00:00.123Z']){
    assert.equal(lifecycle.buildPlan([{...valid,created_at}],request,ARTIFACT_NOW).cleanup_candidates.length,1);
  }
});

function inventoryPage(total_count, artifacts) {
  return {data:{total_count,artifacts}};
}

function mockInventoryPages(sequence) {
  const calls = [];
  const fetchPage = async ({page,per_page}) => {
    assert.equal(per_page,2);
    const next = sequence[calls.length];
    calls.push(page);
    assert.ok(next,'Unexpected inventory page request');
    assert.equal(page,next[0]);
    return next[1];
  };
  return {calls,fetchPage};
}

const inventoryOptions = {perPage:2,now:()=>ARTIFACT_NOW};

test('artifact reconciliation confirms complete normal and empty inventories with a first-page fence', async () => {
  const a = artifact(1,'ordinary-a',60), b = artifact(2,'ordinary-b',61), c = artifact(3,'ordinary-c',62);
  const sequence = [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[a,b])]];
  const mock = mockInventoryPages(sequence);
  assert.deepEqual(await lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),[a,b,c]);
  assert.deepEqual(mock.calls,[1,2,1]);
  const empty = mockInventoryPages([[1,inventoryPage(0,[])],[1,inventoryPage(0,[])]]);
  assert.deepEqual(await lifecycle.reconcileInventory(empty.fetchPage,inventoryOptions),[]);
  assert.deepEqual(empty.calls,[1,1]);
});

test('artifact reconciliation discards overlap, changing totals, and shifted first-page fences', async () => {
  const a = artifact(1,'ordinary-a',60), b = artifact(2,'ordinary-b',61), c = artifact(3,'ordinary-c',62);
  const d = artifact(4,'ordinary-d',63);
  const clean = [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[a,b])]];
  for (const bad of [
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[{...b}])]], // overlap
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(4,[c,d])]], // total drift
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[])]], // truncated final page
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[d,a])]], // same-count replacement
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[b,a])]], // order drift
    [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(4,[a,b])]], // total changes at fence
    [[1,inventoryPage(3,[a,a])]] // intra-page overlap
  ]) {
    const mock = mockInventoryPages([...bad,...clean]);
    assert.deepEqual(await lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),[a,b,c]);
    assert.deepEqual(mock.calls,[...bad,...clean].map(item=>item[0]));
  }
  // Never combine a partial attempt with a later snapshot.
  const changed = [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[b])],
    [1,inventoryPage(2,[c,d])],[1,inventoryPage(2,[c,d])]];
  const mock = mockInventoryPages(changed);
  assert.deepEqual(await lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),[c,d]);
  assert.deepEqual(mock.calls,[1,2,1,1]);
});

test('artifact reconciliation diagnostics identify drift and completion using only counts and fixed reasons', async () => {
  const a = artifact(1,'private-fixture-a',60), b = artifact(2,'private-fixture-b',61);
  const c = artifact(3,'private-fixture-c',62);
  const scenarios = [
    {pages:[[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[b])]],reason:'duplicate-overlap',page:2},
    {pages:[[1,inventoryPage(3,[a,b])],[2,inventoryPage(4,[c])]],reason:'total-count-mismatch',page:2},
    {pages:[[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[])]],reason:'page-length-mismatch',page:2},
    {pages:[[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(4,[a,b])]],reason:'fence-total-mismatch',page:1},
    {pages:[[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[b,a])]],reason:'fence-content-mismatch',page:1}
  ];
  const clean = [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[c])],[1,inventoryPage(3,[a,b])]];
  const fields = ['reason','attempt','page','requests','expectedTotal','observedTotal',
    'expectedLength','observedLength','uniqueCount'];
  for (const scenario of scenarios) {
    const mock = mockInventoryPages([...scenario.pages,...clean]);
    const events = [];
    const inventory = await lifecycle.reconcileInventory(mock.fetchPage,
      {...inventoryOptions,onDiagnostic:event=>events.push(event)});
    assert.deepEqual(inventory,[a,b,c]);
    assert.equal(events.length,2);
    assert.equal(events[0].reason,scenario.reason);
    assert.equal(events[0].attempt,1);
    assert.equal(events[0].page,scenario.page);
    assert.equal(events[0].requests,scenario.pages.length);
    assert.deepEqual(events[1],{reason:'complete',attempt:2,page:1,requests:scenario.pages.length+3,
      expectedTotal:3,observedTotal:3,expectedLength:2,observedLength:2,uniqueCount:3});
    for(const event of events){
      assert.deepEqual(Object.keys(event),fields);
      assert.ok(fields.slice(1).every(key=>Number.isSafeInteger(event[key])));
      assert.doesNotMatch(JSON.stringify(event),/private-fixture|created_at|size_in_bytes|artifact_id/);
    }
  }
});

test('artifact reconciliation rejects malformed pages and conflicting duplicate metadata without retry', async () => {
  const a = artifact(1,'ordinary-a',60), b = artifact(2,'ordinary-b',61);
  const first = [1,inventoryPage(3,[a,b])];
  for (const bad of [
    null, {data:{}}, inventoryPage(-1,[]), inventoryPage(3.5,[]), inventoryPage('3',[]),
    inventoryPage(3,null), inventoryPage(3,[a,b,a]), inventoryPage(1,[{...a,id:0}]),
    inventoryPage(1,[{...a,created_at:'2026-02-31T00:00:00Z'}]),
    inventoryPage(1,[{...a,size_in_bytes:-1}])
  ]) {
    const mock = mockInventoryPages([[1,bad]]);
    await assert.rejects(lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),/Malformed|Invalid/);
    assert.deepEqual(mock.calls,[1]);
  }
  for (const duplicate of [
    {...a,name:'conflicting'}, {...a,size_in_bytes:a.size_in_bytes+1},
    {...a,created_at:b.created_at}, {...a,digest:'different'},
    {...a,created_at:'not-a-timestamp'}
  ]) {
    const mock = mockInventoryPages([first,[2,inventoryPage(3,[duplicate])]]);
    await assert.rejects(lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),/Conflicting|Invalid/);
    assert.deepEqual(mock.calls,[1,2]);
  }
  const conflictingFence = mockInventoryPages([
    first,[2,inventoryPage(3,[artifact(3,'ordinary-c',62)])],
    [1,inventoryPage(3,[{...a,size_in_bytes:a.size_in_bytes+1},b])]
  ]);
  await assert.rejects(lifecycle.reconcileInventory(conflictingFence.fetchPage,inventoryOptions),/Conflicting/);
  assert.deepEqual(conflictingFence.calls,[1,2,1]);
});

test('artifact reconciliation honors attempt and request budgets and never accepts partial inventory', async () => {
  const a = artifact(1,'ordinary-a',60), b = artifact(2,'ordinary-b',61);
  const bad = [[1,inventoryPage(3,[a,b])],[2,inventoryPage(3,[b])]];
  const mock = mockInventoryPages([...bad,...bad,...bad]);
  await assert.rejects(lifecycle.reconcileInventory(mock.fetchPage,inventoryOptions),/bounded retries/);
  assert.deepEqual(mock.calls,[1,2,1,2,1,2]);
  const short = mockInventoryPages([...bad,[1,inventoryPage(3,[a,b])]]);
  await assert.rejects(lifecycle.reconcileInventory(short.fetchPage,{...inventoryOptions,maxRequests:4}),/budget exhausted/);
  assert.deepEqual(short.calls,[1,2,1]);
  const oversized = mockInventoryPages([[1,inventoryPage(100000,[a,b])]]);
  await assert.rejects(lifecycle.reconcileInventory(oversized.fetchPage,inventoryOptions),/budget exhausted/);
  assert.deepEqual(oversized.calls,[1]);
  for(const invalid of [{perPage:101},{maxAttempts:4},{maxRequests:451},{maxRequests:1}]){
    await assert.rejects(lifecycle.reconcileInventory(async()=>{assert.fail('Unexpected request');},
      {...inventoryOptions,...invalid}),/Invalid artifact inventory request bounds/);
  }
  let requests=0;
  const currentInventory = Array.from({length:13369},(_,i)=>artifact(i+1,'ordinary',60));
  const result = await lifecycle.reconcileInventory(async ({page,per_page}) => {
    requests++;
    const start=(page-1)*per_page;
    return inventoryPage(currentInventory.length,currentInventory.slice(start,start+per_page));
  },{now:()=>ARTIFACT_NOW});
  assert.equal(result.length,13369);
  assert.equal(requests,135);
});

test('artifact lifecycle requires explicit force/default-branch authorization and matching plan', async () => {
  const inventory = [artifact(1,'old ordinary',60)];
  const request = artifactRequest();
  const plan = lifecycle.buildPlan(inventory, request, ARTIFACT_NOW);
  let calls = 0;
  const lookup = async () => {calls++; return inventory[0];};
  const deletion = async () => {throw new Error('unexpected destructive call');};
  for (const options of [
    {request: artifactRequest({force_cleanup:false})},
    {request: artifactRequest({action:'analyze'})},
    {eventName: 'schedule'},
    {ref: 'refs/heads/feature'},
    {plan: {...plan, request: artifactRequest({retention_days:90})}},
    {plan: {...plan, cleanup_candidates: [...plan.cleanup_candidates,...plan.cleanup_candidates]}}
  ]) {
    await assert.rejects(lifecycle.executeCleanup(authorization(request, plan, lookup, deletion, options)));
  }
  assert.equal(calls, 0);
});

test('artifact lifecycle revalidates immutable metadata, caps deletions and reports partial failure', async () => {
  const inventory = Array.from({length:25}, (_,i)=>artifact(i+1,'ordinary-' + i, 60, 1));
  const request = artifactRequest();
  const plan = lifecycle.buildPlan(inventory, request, ARTIFACT_NOW);
  const deleted = [];
  const result = await lifecycle.executeCleanup(authorization(request, plan, async id => {
    if (id === 1) return artifact(id,'newly-created',1);
    if (id === 2) throw Object.assign(new Error('already gone'),{status:404});
    if (id === 3) throw Object.assign(new Error('metadata failed'),{status:403});
    return inventory[id-1];
  }, async id => {
    if (id === 4) throw Object.assign(new Error('deletion failed'),{status:503});
    deleted.push(id);
  }));
  assert.equal(result.attempted,20);
  assert.equal(result.successful,16);
  assert.equal(result.failed,2);
  assert.equal(result.skipped,2);
  assert.equal(result.deferred,5);
  assert.deepEqual(deleted,Array.from({length:16},(_,i)=>i+5));
  assert.equal(result.total_size_cleaned_mb,16);
});

test('artifact lifecycle uses exact plain decimals and never calls incomplete work healthy', () => {
  for (const value of [0,1/1073741824,1e-12,0.8,5,1000000]) {
    const plain = lifecycle.decimal(value);
    assert.match(plain,/^[0-9]+(?:\.[0-9]+)?$/);
    assert.equal(Number(plain),value);
  }
  const ready = {discovery:'success',storage:'success',cleanup:'skipped',policy:'success',liveRequested:false,
    total:'3',candidates:'1',usage:'0.0000000009313225746154785',warning:'4',critical:'5'};
  assert.equal(lifecycle.assessLifecycle(ready).status,'healthy');
  assert.equal(lifecycle.assessLifecycle({...ready,usage:'4'}).status,'warning');
  assert.equal(lifecycle.assessLifecycle({...ready,usage:'5'}).status,'critical');
  assert.equal(lifecycle.assessLifecycle({...ready,liveRequested:true,cleanup:'success'}).status,'healthy');
  for (const invalid of [
    {discovery:'failure',total:'',usage:''}, {storage:'failure'}, {policy:'cancelled'},
    {liveRequested:true,cleanup:'skipped'}, {liveRequested:true,cleanup:'failure'},
    {cleanup:'success'}, {usage:'1e-8'}, {candidates:'4'}, {warning:'',critical:''}
  ]) {
    const summary = lifecycle.renderLifecycleSummary({...ready,...invalid});
    assert.equal(summary.status,'incomplete');
    assert.match(summary.report,/Incomplete/);
    assert.doesNotMatch(summary.report,/completed within configured thresholds/);
  }
  assert.match(lifecycle.renderLifecycleSummary({...ready,discovery:'failure'}).report,/Unavailable/);
  assert.match(lifecycle.renderLifecycleSummary({...ready,cleanup:'failure',liveRequested:true}).report,/cleanup \| Failed/);
  assert.match(lifecycle.renderLifecycleSummary({...ready,usage:'10'}).report,/report-only/);
});

test('artifact lifecycle workflow uses read-only planning, guards the sole write job, and executes only mocked APIs', async () => {
  const workflow = path.join(source,'.github','workflows','artifact-lifecycle-manager.yml');
  const liveWorkflow = path.join(source,'.github','workflows','artifact-lifecycle-manager-live.yml');
  function loadWorkflow(file) {
    const yaml = spawnSync('python3',['-c','import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))',file],{encoding:'utf8'});
    assert.equal(yaml.status,0,yaml.stderr);
    return JSON.parse(yaml.stdout);
  }
  const data = loadWorkflow(workflow);
  const liveData = loadWorkflow(liveWorkflow);
  const jobs = data.jobs;
  const liveJobs = liveData.jobs;
  assert.equal(data.permissions.actions,'read');
  assert.equal(liveData.permissions.actions,'read');
  assert.equal(data.true.workflow_dispatch,null);
  assert.equal(liveData.true.workflow_dispatch,null);
  assert.equal(data.true.workflow_call.inputs.live_requested.default,false);
  // Workflow-call outputs can reference only job outputs, not job.result.
  // Each complete marker runs after its mandatory evidence artifact upload.
  for (const [key,job] of [['discovery_result','manage-artifacts'],
                           ['storage_result','storage-analysis'],
                           ['policy_result','retention-policy-manager']]) {
    assert.equal(data.true.workflow_call.outputs[key].value,
      '${{ jobs.'+job+'.outputs.evidence_result }}');
    assert.equal(jobs[job].outputs.evidence_result,'${{ steps.complete.outputs.result }}');
    const tail=jobs[job].steps.slice(-2);
    assert.match(tail[0].uses,/actions\/upload-artifact@/);
    assert.equal(tail[0].with['if-no-files-found'],'error');
    assert.equal(tail[1].id,'complete');
    assert.match(tail[1].run,/result=success/);
  }
  assert.deepEqual(Object.entries(jobs).filter(([,job])=>job.permissions?.actions==='write'),[]);
  assert.deepEqual(Object.entries(liveJobs).filter(([,job])=>job.permissions?.actions==='write').map(([key])=>key),['automated-cleanup']);
  assert.match(liveJobs['automated-cleanup'].if,/needs\.plan\.result == 'success'/);
  assert.equal(liveJobs['automated-cleanup'].needs,'plan');
  for (const key of ['live_authorized','discovery_result','storage_result','policy_result']) {
    assert.match(liveJobs['automated-cleanup'].if,new RegExp('needs\\.plan\\.outputs\\.'+key));
  }
  assert.deepEqual(liveJobs.plan.permissions,{contents:'read',actions:'read'});
  assert.equal(liveJobs.plan.uses,'./.github/workflows/artifact-lifecycle-manager.yml');
  assert.equal(liveJobs.plan.with.live_requested,true);
  assert.doesNotMatch(fs.readFileSync(workflow,'utf8') + fs.readFileSync(liveWorkflow,'utf8'),/gh issue create|issues: write|context.payload.inputs/);
  for (const job of [...Object.values(jobs),...Object.values(liveJobs)]) {
    for (const step of (job.steps || [])) {
      if (step.uses?.startsWith('actions/checkout@')) assert.equal(step.with?.['persist-credentials'],false);
      if (step.uses?.startsWith('actions/github-script@') && step.with?.script.includes('deleteArtifact(')) {
        assert.equal(job,liveJobs['automated-cleanup']);
      }
    }
  }
  const planSource = jobs['manage-artifacts'].steps.find(step=>step.id==='analyze').with.script;
  const liveSource = liveJobs['automated-cleanup'].steps.find(step=>step.with?.script?.includes('executeCleanup')).with.script;
  const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
  const files = new Map();
  const fakeRequire = name => {
    if (name === 'node:fs') return {writeFileSync:(file,data)=>files.set(file,data),readFileSync:file=>files.get(file)};
    if (name === './scripts/artifact-lifecycle.cjs') return lifecycle;
    if (name === './.github/artifact-lifecycle-policy.json') return JSON.parse(fs.readFileSync(path.join(source,'.github/artifact-lifecycle-policy.json'),'utf8'));
    throw new Error('Unexpected workflow require');
  };
  const now = Date.now();
  const inv = [artifact(1,'ordinary-old',100,10,now),artifact(2,'sast-security-recent',20,200,now)];
  const calls=[];
  const listCalls=[];
  const github = {
    rest: {repos:{get:async()=>({data:{default_branch:'main'}})},actions: {
      listArtifactsForRepo: async ({page,per_page,owner,repo}) => {
        assert.equal(owner,'fixture'); assert.equal(repo,'test'); assert.equal(per_page,100);
        listCalls.push(page);
        return inventoryPage(inv.length,inv.slice((page-1)*per_page,page*per_page));
      },
      getArtifact: async ({artifact_id}) => {calls.push(['get',artifact_id]);return {data: inv.find(x=>x.id===artifact_id)};},
      deleteArtifact: async ({artifact_id}) => {calls.push(['delete',artifact_id]);}
    }}
  };
  const summary = {addRaw:()=>summary,write:async()=>{}};
  const outputs = new Map();
  const auditLogs = [];
  const inventoryLogs = [];
  const core = {summary,setOutput:(key,value)=>outputs.set(key,value),
    info:value=>(value.startsWith('Artifact inventory: ') ? inventoryLogs : auditLogs).push(value),
    warning:value=>auditLogs.push(value),
    setFailed:message=>{throw new Error(message);}};
  const context = {repo:{owner:'fixture',repo:'test'},eventName:'workflow_dispatch',ref:'refs/heads/main',
    payload:{repository:{default_branch:'main'}, inputs:{action:'cleanup',force_cleanup:'true',retention_days:'1'}}};
  const runPlan = new AsyncFunction('require','github','context','core','process',planSource);
  const runLive = new AsyncFunction('require','github','context','core',liveSource);
  await runPlan(fakeRequire,github,context,core,{env:{LIVE_REQUESTED:'false'}});
  assert.deepEqual(calls,[]);
  assert.match(outputs.get('total_size_gb'),/^[0-9]+(?:\.[0-9]+)?$/);
  assert.deepEqual(listCalls,[1,1]);
  const preview = JSON.parse(files.get('artifact_analysis.json'));
  assert.equal(preview.request.force,false);
  assert.equal(outputs.get('live_authorized'),'false');
  assert.equal(preview.request.retention,30);
  assert.deepEqual(preview.cleanup_candidates.map(x=>x.id),[1]);
  files.set('artifact-plan/artifact_analysis.json', files.get('artifact_analysis.json'));
  await assert.rejects(runLive(fakeRequire,github,context,core),/does not match/);
  assert.deepEqual(calls,[]);
  await assert.rejects(runPlan(fakeRequire,github,{...context,ref:'refs/heads/feature'},core,{env:{LIVE_REQUESTED:'true'}}),/default branch/);
  assert.deepEqual(listCalls,[1,1]);
  await runPlan(fakeRequire,github,context,core,{env:{LIVE_REQUESTED:'true'}});
  assert.equal(outputs.get('live_authorized'),'true');
  files.set('artifact-plan/artifact_analysis.json', files.get('artifact_analysis.json'));
  await assert.rejects(runLive(fakeRequire,github,{...context,ref:'refs/heads/MAIN'},core),/default branch/);
  assert.deepEqual(calls,[]);
  await runLive(fakeRequire,github,context,core);
  assert.deepEqual(calls,[['get',1],['delete',1]]);
  assert.deepEqual(auditLogs,['Attempting verified artifact deletion ID 1','Deleted artifact ID 1']);
  assert.ok(auditLogs.every(line=>!line.includes('ordinary-old')&&!line.includes('sast-security-recent')));
  assert.deepEqual(JSON.parse(files.get('cleanup_results.json')).deleted_ids,[1]);
  assert.deepEqual(listCalls,[1,1,1,1]);
  // An unstable inventory cannot publish a new plan or outputs, even on a
  // force-authorized request; the dependent cleanup job cannot start.
  const previousPlan = files.get('artifact_analysis.json');
  const previousOutputs = new Map(outputs);
  let badReads = 0;
  github.rest.actions.listArtifactsForRepo = async () => {
    badReads++;
    return inventoryPage(2,[inv[0],inv[0]]);
  };
  await assert.rejects(runPlan(fakeRequire,github,context,core,{env:{LIVE_REQUESTED:'true'}}),
    /bounded retries/);
  assert.equal(badReads,3);
  const diagnosticEvents = inventoryLogs.map(line=>JSON.parse(line.slice('Artifact inventory: '.length)));
  assert.deepEqual(diagnosticEvents.map(e=>e.reason),
    ['complete','complete','duplicate-overlap','duplicate-overlap','duplicate-overlap']);
  assert.ok(inventoryLogs.every(line=>!line.includes('ordinary-old')&&!line.includes('sast-security-recent')));
  assert.equal(files.get('artifact_analysis.json'),previousPlan);
  assert.deepEqual(outputs,previousOutputs);
  assert.deepEqual(calls,[['get',1],['delete',1]]);
  github.rest.actions.deleteArtifact = async ({artifact_id}) => {
    calls.push(['delete-failed', artifact_id]); throw new Error('sensitive-response-body');
  };
  await assert.rejects(runLive(fakeRequire,github,context,core));
  assert.deepEqual(auditLogs.slice(-2),['Attempting verified artifact deletion ID 1','Deletion request failed for artifact ID 1']);
  assert.ok(auditLogs.every(line=>!line.includes('sensitive-response-body')));
  assert.equal(JSON.parse(files.get('cleanup_results.json')).failed,1);

  const summarySource = liveJobs['lifecycle-summary'].steps.find(step=>step.with?.script?.includes('renderLifecycleSummary')).with.script;
  const runSummary = new AsyncFunction('require','core','process','context',summarySource);
  const complete = {DISCOVERY_RESULT:'success',STORAGE_RESULT:'success',CLEANUP_RESULT:'success',
    POLICY_RESULT:'success',LIVE_REQUESTED:'true',TOTAL_ARTIFACTS:'2',TOTAL_SIZE_GB:'0.0000000009313225746154785',
    CLEANUP_CANDIDATES:'1',WARNING_GB:'4',BUDGET_GB:'5'};
  await runSummary(fakeRequire,core,{env:complete},{repo:{owner:'fixture',repo:'test'},runId:123});
  assert.match(files.get('lifecycle-summary.md'),/completed within configured thresholds/);
  await assert.rejects(runSummary(fakeRequire,core,{env:{...complete,CLEANUP_RESULT:'failure'}},{repo:{owner:'fixture',repo:'test'},runId:123}));
  assert.match(files.get('lifecycle-summary.md'),/Incomplete/);
  await assert.rejects(runSummary(fakeRequire,core,{env:{...complete,DISCOVERY_RESULT:'failure',TOTAL_SIZE_GB:''}},{repo:{owner:'fixture',repo:'test'},runId:123}));
  assert.match(files.get('lifecycle-summary.md'),/Unavailable/);
});
