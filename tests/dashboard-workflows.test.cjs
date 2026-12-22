'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const read = name => fs.readFileSync(path.join(__dirname, '../.github/workflows/', name+'.yml'), 'utf8');
const generator = read('dashboard-generate-report');
const publisher = read('dashboard-publish-report');
const realGit = spawnSync('which',['git'],{encoding:'utf8'}).stdout.trim();

function stepScript(workflow, name) {
  const lines=workflow.split('\n');
  let i=lines.indexOf('      - name: '+name);
  assert.ok(i>=0,name);
  while(lines[++i]!=='        run: |') assert.ok(i<lines.length,name+' run');
  const block=[];
  while(++i<lines.length && (lines[i].startsWith('          ') || lines[i]==='')) block.push(lines[i].slice(10));
  return block.join('\n');
}
function execute(script, cwd, env={}) {
  return spawnSync('bash',['-e','-o','pipefail','-c',script],{
    cwd,env:{...process.env,...env},encoding:'utf8'
  });
}
function pass(result) {
  assert.equal(result.status,0,result.stderr+'\n'+result.stdout);
  return result.stdout;
}
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-workflow-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('four manual modes are fixed; only primary schedules/issues and authorized Markdown modes publish',()=>{
  for(const [mode,filename] of [
    ['comprehensive','dashboard-generation'],
    ['executive','dashboard-generation-executive'],
    ['technical','dashboard-generation-technical'],
    ['stakeholder','dashboard-generation-stakeholder']
  ]){
    const src=read(filename);
    assert.match(src,/workflow_dispatch:\npermissions:\n  contents: read/);
    assert.match(src,/generate-dashboard:\n    permissions:\n      contents: read\n      issues: read\n    uses: \.\/\.github\/workflows\/dashboard-generate-report.yml/);
    assert.match(src,new RegExp('dashboard_type: '+mode+'\\n'));
    if(mode==='comprehensive'||mode==='executive'){
      assert.match(src,/publish-dashboard:\n    needs: generate-dashboard/);
      assert.match(src,/github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
      assert.match(src,/toJSON\(github\.event\.inputs\) == '\{\}' \|\| toJSON\(github\.event\.inputs\) == 'null'/);
      assert.match(src,/permissions:\n      contents: write\n    uses: \.\/\.github\/workflows\/dashboard-publish-report.yml/);
    } else assert.doesNotMatch(src,/contents: write|publish-dashboard/);
    if(mode==='comprehensive'){
      assert.match(src,/cron: '0 \*\/6 \* \* \*'/);
      assert.match(src,/issues:\n    types: \[opened, closed, labeled\]/);
      assert.match(src,/pull_request:\n    types: \[opened, closed\]/);
    }else assert.doesNotMatch(src,/^  (schedule|issues|pull_request):/m);
  }
  assert.match(generator,/permissions:\n  contents: read\n  issues: read/);
  assert.doesNotMatch(generator,/contents: write|actions\/checkout|git push/);
  assert.match(generator,/name: dashboard-report-\$\{\{ github\.run_id \}\}\n          path: dashboards\//);
  assert.match(publisher,/needs: authorize-publication/);
  assert.match(publisher,/ref: refs\/heads\/develop/);
  assert.match(publisher,/name: dashboard-report-\$\{\{ github\.run_id \}\}/);
  assert.doesNotMatch(publisher,/git rebase|git push[^\n]*--force|git push[^\n]*HEAD:develop/);
});

test('publication authorization gate rejects PRs, non-default refs, legacy inputs and non-Markdown modes',t=>{
  const dir=fixture(t);
  const script=stepScript(publisher,'Require a trusted publication context');
  for(const [event,ref,branch,mode,legacy,expected] of [
    ['schedule','refs/heads/main','main','comprehensive','',0],
    ['issues','refs/heads/main','main','comprehensive','',0],
    ['workflow_dispatch','refs/heads/main','main','executive','',0],
    ['workflow_dispatch','refs/heads/trunk','trunk','comprehensive','',0],
    ['pull_request','refs/heads/main','main','comprehensive','',2],
    ['workflow_dispatch','refs/heads/feature','main','comprehensive','',2],
    ['workflow_dispatch','refs/tags/main','main','comprehensive','',2],
    ['workflow_dispatch','refs/heads/main','','comprehensive','',2],
    ['workflow_dispatch','refs/heads/main','main','technical','',2],
    ['workflow_dispatch','refs/heads/main','main','stakeholder','',2],
    ['workflow_dispatch','refs/heads/main','main','comprehensive','executive',2]
  ]){
    const result=execute(script,dir,{EVENT_NAME:event,REQUESTED_REF:ref,DEFAULT_BRANCH:branch,DASHBOARD_TYPE:mode,DISPATCH_INPUTS:legacy ? JSON.stringify({dashboard_type:legacy}) : '{}'});
    assert.equal(result.status,expected,JSON.stringify({event,ref,branch,mode,legacy})+result.stderr);
  }
});

test('all four generator modes retain real outputs without repository checkout or live API',t=>{
  const root=fixture(t);
  const bin=path.join(root,'bin');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'gh'),`#!/bin/bash
set -eu
[[ "$GH_REPO" == 'example/project' ]]
if [[ "$*" == *'number,title'* ]]; then
  printf '%s\\n' '- #42: Fixture issue'
elif [[ "$*" == *'--jq'* ]]; then
  printf '%s\\n' '2'
elif [[ "$*" == *'--state all'* ]]; then
  printf '%s\\n' '[{"number":1},{"number":2},{"number":3}]'
elif [[ "$*" == *'--state closed'* ]]; then
  printf '%s\\n' '[{"number":1}]'
else
  printf '%s\\n' '[{"number":2},{"number":3}]'
fi
`,{mode:0o700});
  for(const mode of ['comprehensive','executive','technical','stakeholder']){
    const dir=path.join(root,mode);fs.mkdirSync(dir);
    const output=path.join(dir,'outputs');
    const env={PATH:bin+path.delimiter+process.env.PATH,GH_REPO:'example/project',GITHUB_OUTPUT:output,DASHBOARD_TYPE:mode};
    pass(execute(stepScript(generator,'Validate report mode'),dir,env));
    pass(execute(stepScript(generator,'📊 Collect Dashboard Metrics'),dir,env));
    const metrics=Object.fromEntries(fs.readFileSync(output,'utf8').trim().split('\n').map(l=>l.split('=')));
    const interpolate=s=>s.replace(/\$\{\{ steps\.metrics\.outputs\.(\w+) \}\}/g,(_,key)=>{
      assert.ok(Object.hasOwn(metrics,key),key);return metrics[key];
    }).replace(/\$\{\{ env\.DASHBOARD_TITLE \}\}/g,'Project health').replace(/\$\{\{ github\.repository \}\}/g,'example/project');
    if(mode==='comprehensive')pass(execute(interpolate(stepScript(generator,'📊 Generate Comprehensive Dashboard')),dir,env));
    if(mode==='executive')pass(execute(interpolate(stepScript(generator,'📊 Generate Executive Dashboard')),dir,env));
    const dataEnv={...env,...Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k.toUpperCase(),v]))};
    pass(execute(stepScript(generator,'📊 Generate Dashboard'),dir,dataEnv));
    const summary=pass(execute(stepScript(generator,'Dashboard summary'),dir,env));
    const dataDir=path.join(dir,'dashboards/data');
    const files=fs.readdirSync(dataDir);
    assert.equal(files.length,1);
    const report=JSON.parse(fs.readFileSync(path.join(dataDir,files[0]),'utf8'));
    assert.equal(report.dashboard_type,mode);
    assert.equal(report.metrics.total_issues,3);
    assert.equal(report.project_health.completion_rate,33);
    assert.equal(fs.existsSync(path.join(dir,'dashboards/project-health-dashboard.md')),mode==='comprehensive');
    assert.equal(fs.existsSync(path.join(dir,'dashboards/executive/executive-dashboard.md')),mode==='executive');
    if(mode==='technical'||mode==='stakeholder')assert.match(summary,/Machine-readable metrics only/);
  }
});

test('publisher starts at develop tip and commits only allowlisted report with no real push',t=>{
  const root=fixture(t);const repo=path.join(root,'repo');fs.mkdirSync(repo);
  const bin=path.join(root,'bin');fs.mkdirSync(bin);
  const pushLog=path.join(root,'push-log');
  fs.writeFileSync(path.join(bin,'git'),`#!/bin/bash
set -eu
if [[ "$1" == push ]]; then
  printf '%s\\n' "$*" >> "$PUSH_LOG"
  exit "\${PUSH_RESULT:-0}"
fi
exec "$REAL_GIT" "$@"
`,{mode:0o700});
  const git=(...args)=>pass(spawnSync(realGit,args,{cwd:repo,encoding:'utf8'})).trim();
  git('init','-b','develop');git('config','user.email','test@example.invalid');git('config','user.name','Test');
  fs.mkdirSync(path.join(repo,'dashboards'));fs.writeFileSync(path.join(repo,'dashboards/project-health-dashboard.md'),'old\n');
  fs.writeFileSync(path.join(repo,'unrelated.txt'),'baseline\n');
  git('add','.');git('commit','-m','develop baseline');
  const base=git('rev-parse','HEAD');git('update-ref','refs/remotes/origin/develop',base);
  const reports=path.join(root,'reports');fs.mkdirSync(path.join(reports,'executive'),{recursive:true});
  fs.writeFileSync(path.join(reports,'project-health-dashboard.md'),'new comprehensive\n');
  fs.writeFileSync(path.join(reports,'executive/executive-dashboard.md'),'new executive\n');
  fs.writeFileSync(path.join(reports,'unrelated.txt'),'do not copy\n');
  const script=stepScript(publisher,'Publish only the generated Markdown report');
  const env={PATH:bin+path.delimiter+process.env.PATH,REAL_GIT:realGit,PUSH_LOG:pushLog,REPORT_DIR:reports,DASHBOARD_TYPE:'comprehensive'};
  git('checkout','-b','foreign');fs.writeFileSync(path.join(repo,'foreign.txt'),'foreign commit\n');git('add','foreign.txt');git('commit','-m','unrelated foreign commit');
  const foreign=git('rev-parse','HEAD');
  assert.equal(execute(script,repo,env).status,2);
  assert.equal(git('rev-parse','HEAD'),foreign);
  assert.equal(fs.existsSync(pushLog),false);
  git('checkout','develop');
  // The report source must not be a symlink even when it points at a regular file.
  const report=path.join(reports,'project-health-dashboard.md');
  fs.rmSync(report);fs.symlinkSync(path.join(reports,'unrelated.txt'),report);
  assert.equal(execute(script,repo,env).status,2);
  assert.equal(fs.existsSync(pushLog),false);
  fs.rmSync(report);fs.writeFileSync(report,'new comprehensive\n');
  pass(execute(script,repo,env));
  assert.equal(git('rev-parse','HEAD^'),base);
  assert.equal(git('diff-tree','--no-commit-id','--name-only','-r','HEAD'),'dashboards/project-health-dashboard.md');
  assert.equal(git('show','HEAD:dashboards/project-health-dashboard.md'),'new comprehensive');
  assert.equal(git('show','HEAD:unrelated.txt'),'baseline');
  assert.equal(fs.readFileSync(pushLog,'utf8'),'push origin HEAD:refs/heads/develop\n');
  // Simulate existing develop after the captured (mocked) push, and check executive mode.
  git('update-ref','refs/remotes/origin/develop',git('rev-parse','HEAD'));
  const previous=git('rev-parse','HEAD');
  pass(execute(script,repo,{...env,DASHBOARD_TYPE:'executive'}));
  assert.equal(git('rev-parse','HEAD^'),previous);
  assert.equal(git('diff-tree','--no-commit-id','--name-only','-r','HEAD'),'dashboards/executive/executive-dashboard.md');
  assert.equal(git('show','HEAD:dashboards/executive/executive-dashboard.md'),'new executive');
  assert.equal(fs.readFileSync(pushLog,'utf8').trim().split('\n').length,2);
  git('update-ref','refs/remotes/origin/develop',git('rev-parse','HEAD'));
  // Idempotent report does not commit or invoke even the mocked push.
  const current=git('rev-parse','HEAD');
  pass(execute(script,repo,{...env,DASHBOARD_TYPE:'executive'}));
  assert.equal(git('rev-parse','HEAD'),current);
  assert.equal(fs.readFileSync(pushLog,'utf8').trim().split('\n').length,2);
  // An unrelated staged path is rejected before report staging.
  fs.writeFileSync(path.join(repo,'unrelated.txt'),'staged unrelated\n');
  git('add','unrelated.txt');
  assert.equal(execute(script,repo,{...env,DASHBOARD_TYPE:'executive'}).status,2);
  assert.equal(git('rev-parse','HEAD'),current);
  assert.equal(fs.readFileSync(pushLog,'utf8').trim().split('\n').length,2);
  git('reset','--hard',current);
  // Simulated non-fast-forward rejection: one non-forced attempt and no retry/rebase.
  fs.writeFileSync(path.join(reports,'executive/executive-dashboard.md'),'changed executive\n');
  assert.equal(execute(script,repo,{...env,DASHBOARD_TYPE:'executive',PUSH_RESULT:'1'}).status,1);
  assert.equal(git('rev-parse','HEAD^'),current);
  assert.equal(fs.readFileSync(pushLog,'utf8').trim().split('\n').length,3);
  assert.ok(fs.readFileSync(pushLog,'utf8').trim().split('\n').every(line=>line==='push origin HEAD:refs/heads/develop'));
});
