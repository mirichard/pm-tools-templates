'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {snapshotTime, cell, replaceBlock, projectItems, collect, render, publish} = require('../scripts/roadmap-sync.cjs');
const workflow = require('node:fs').readFileSync(
  require('node:path').join(__dirname, '../.github/workflows/roadmap-sync.yml'), 'utf8'
);

test('all main pushes trigger reconciliation and pull requests only run validation', () => {
  assert.doesNotMatch(workflow, /^  pull_request_target:/m);
  const push = workflow.match(/^  push:\n((?:    [^\n]*\n)+)/m);
  assert.ok(push, 'expected a push trigger');
  assert.equal(push[1].trim(), 'branches: [main]');
  assert.match(workflow, /^  pull_request:\n    paths:\n/m);
  assert.match(workflow, /^  reconcile:\n    if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'\n    needs: test\n    environment: roadmap-sync-writer$/m);
});

test('roadmap credentials and write permissions stay in the trusted reconcile job', () => {
  const [validation, reconcile] = workflow.split(/^  reconcile:$/m);
  assert.match(validation, /^permissions:\n  contents: read\n\n/m);
  assert.doesNotMatch(validation, /secrets\.|: write\b|write-all/);
  assert.match(reconcile, /^    permissions:\n      contents: read\n      issues: read\n      pull-requests: read\n    steps:/m);
  assert.match(reconcile, /uses: actions\/create-github-app-token@[a-f0-9]{40}/);
  assert.match(reconcile, /private-key: \$\{\{ secrets\.ROADMAP_APP_PRIVATE_KEY \}\}/);
  assert.match(reconcile, /permission-contents: write\n          permission-pull-requests: write/);
  assert.match(reconcile, /github-token: \$\{\{ github\.token \}\}/);
  assert.match(reconcile, /getOctokit\(process\.env\.ROADMAP_WRITE_TOKEN\)/);
  assert.doesNotMatch(reconcile, /ROADMAP_PR_TOKEN|permission-issues: write/);
  assert.match(reconcile, /uses: actions\/checkout@[a-f0-9]{40}[^\n]*\n        with:\n(?:          #[^\n]*\n)*          ref: \$\{\{ github\.event\.repository\.default_branch \}\}\n          persist-credentials: false/);
});

const fixture = () => ({issues: [
  {number: 78, title: 'Roadmap', state: 'closed', reason: 'completed', parent: 319, milestone: {number:35,title:'v2.4.0',state:'open'}, types: ['type:story']},
  {number: 1383, title: 'Residual', state: 'open', reason: null, parent: 319, types: ['type:story']}
], roadmap: [{number:78, Status:'Done', Outcome:'O4', Horizon:'Now'},
  {number:1383, Status:'Todo', Outcome:'O4', Horizon:'Unscheduled'}],
  sprint: [{number:78, Status:'Done', Sprint:'Sprint 1'}]});

test('accepted closeout and unscheduled residual remain distinct', () => {
  const result = render(fixture());
  assert.deepEqual(result.warnings, []);
  assert.match(result.summary, /Closed \(completed\)/);
  assert.doesNotMatch(result.summary, /Residual/);
  assert.match(result.register, /Residual.*Open.*319.*Unscheduled/);
});
test('closed not-planned remains visibly distinct from completed', () => {
  const data=fixture(); data.issues[0].reason='not_planned';
  assert.match(render(data).summary, /Closed \(not_planned\)/);
});
test('flags missing mapping, open Done, closed active and conflicting boards without mutating inputs', () => {
  const data=fixture(); data.roadmap[0].Status='In Progress'; data.roadmap[1].Status='Done';
  delete data.roadmap[1].Outcome; data.issues[1].types=[];
  const before=JSON.stringify(data), result=render(data);
  assert.equal(JSON.stringify(data),before);
  assert.ok(result.warnings.some(x=>x.includes('closed issue')));
  assert.ok(result.warnings.some(x=>x.includes('open issue')));
  assert.ok(result.warnings.some(x=>x.includes('board statuses differ')));
  assert.ok(result.warnings.some(x=>x.includes('missing Outcome')));
  assert.ok(result.warnings.some(x=>x.includes('type label')));
});
test('new open issue outside the board and archived open item are visible drift', () => {
  const data=fixture(); data.roadmap[1].archived=true;
  data.issues.push({number:9999,title:'New',state:'open',types:['type:task']});
  assert.equal(render(data).warnings.filter(x=>x.includes('missing or archived')).length,2);
});
test('deterministic ordering and no wall-clock timestamp churn', () => {
  const data=fixture(), first=render(data); data.issues.reverse(); data.roadmap.reverse();
  assert.deepEqual(render(data), first);
});
test('untrusted titles cannot inject table rows or HTML', () => {
  assert.equal(cell('<img> | [link]\nnext'), '&lt;img&gt; &#124; &#91;link&#93; next');
});
test('replace only one marked block and reject missing or duplicate markers', () => {
  const source='Strategy\n<!-- roadmap-sync:start -->\nold\n<!-- roadmap-sync:end -->\nDecision';
  assert.equal(replaceBlock(source,'new'),source.replace('old','new'));
  assert.throws(()=>replaceBlock('no markers','new'));
  assert.throws(()=>replaceBlock(source+'<!-- roadmap-sync:start -->','new'));
});
function page(number, more=false, truncated=false) {
  return {user:{projectV2:{items:{pageInfo:{hasNextPage:more,endCursor:more?'next':null}, nodes:[{
    isArchived:false,content:{__typename:'Issue',number,repository:{nameWithOwner:'mirichard/pm-tools-templates'}},
    fieldValues:{pageInfo:{hasNextPage:truncated},nodes:[{field:{name:'Status'},name:'Todo'}]}
  }]}}}};
}
test('projects paginate completely and pass cursors', async () => {
  const calls=[]; const result=await projectItems(async(q,args)=>{calls.push(args.cursor);return page(calls.length,calls.length===1);},11);
  assert.equal(result.length,2); assert.deepEqual(calls,[null,'next']);
});
test('missing/inaccessible projects and truncated fields fail closed', async () => {
  await assert.rejects(projectItems(async()=>({user:{projectV2:null}}),11),/unavailable/);
  await assert.rejects(projectItems(async()=>page(1,false,true),11),/truncated/);
  await assert.rejects(projectItems(async()=>{throw Error('denied');},11),/denied/);
});
test('collector uses all-open paginated list and includes retained closed items; excludes PRs', async () => {
  const reads=[];
  const github={paginate:async()=>[{number:2000},{number:2001,pull_request:{}}],rest:{issues:{listForRepo:()=>{},get:async({issue_number})=>{
    reads.push(issue_number);return {data:{title:'Issue',state:'closed',state_reason:'completed',labels:[{name:'type:story'}],parent_issue_url:'https://api.github.com/repos/mirichard/pm-tools-templates/issues/319'}};
  }}}};
  const result=await collect(github,async(q,args)=>page(args.number===11?78:75));
  assert.ok(reads.includes(2000));assert.ok(reads.includes(1367));assert.ok(!reads.includes(2001));
  assert.equal(result.issues[0].parent,319);
});
function publisher({existing=false, same=false, human=false, foreignPR=false}={}) {
  const calls=[]; const contents={'ROADMAP.md':'new','backlog/roadmap-status.md':'register'};
  const record=name=>async args=>{calls.push({name,args});return {data:{sha:name,html_url:'https://github.com/example/pr'}};};
  const github={paginate:async()=>existing?[{number:1,body:foreignPR?'Human PR':'<!-- roadmap-sync:v1 -->',html_url:'existing'}]:[],rest:{
    git:{getRef:async()=>{if(!existing)throw Object.assign(Error(),{status:404});return {data:{object:{sha:'head'}}};},
      getCommit:async({commit_sha})=>({data:{message:commit_sha==='head'&&human?'manual':'docs(roadmap): refresh generated status',tree:{sha:'tree'}}}),
      createTree:record('tree'),createCommit:record('commit'),createRef:record('createRef'),updateRef:record('updateRef')},
    repos:{getContent:async({path})=>({data:{encoding:'base64',content:Buffer.from(same?contents[path]:'old').toString('base64')}})},
    pulls:{list:()=>{},create:record('createPR'),update:record('updatePR')}
  }};
  return {github,calls,contents};
}
test('first publication writes only allowed files and creates one PR', async () => {
  const x=publisher();await publish(x.github,x.contents,{warnings:[],digest:'digest'},'base');
  assert.deepEqual(x.calls.find(x=>x.name==='tree').args.tree.map(x=>x.path),['ROADMAP.md','backlog/roadmap-status.md']);
  assert.equal(x.calls.filter(x=>x.name==='createPR').length,1);
});
test('existing PR is refreshed fast-forward without another PR', async () => {
  const x=publisher({existing:true});await publish(x.github,x.contents,{warnings:[],digest:'digest'},'base');
  assert.equal(x.calls.filter(x=>x.name==='createPR').length,0);
  assert.equal(x.calls.find(x=>x.name==='updateRef').args.force,false);
  assert.deepEqual(x.calls.find(x=>x.name==='commit').args.parents,['head','base']);
});
test('identical pending snapshot makes no writes', async () => {
  const x=publisher({existing:true,same:true});await publish(x.github,x.contents,{warnings:[],digest:'digest'},'base');assert.equal(x.calls.length,0);
});
test('human branch or foreign PR is not overwritten', async () => {
  for(const options of [{existing:true,human:true},{existing:true,foreignPR:true}]) {
    const x=publisher(options);await assert.rejects(publish(x.github,x.contents,{warnings:[],digest:'digest'},'base'));
    assert.equal(x.calls.length,0);
  }
});

test('freshness preserves main and pending timestamps but advances for changed data', () => {
  const old = '2026-09-26T18:05:00.000Z', now = '2026-09-26T20:05:00.000Z';
  const record = digest => `Snapshot updated at: ${old} (UTC).\nSnapshot fingerprint: \`${digest}\``;
  assert.equal(snapshotTime('same', [record('same')], now), old);
  assert.equal(snapshotTime('same', [record('older'), record('same')], now), old);
  assert.equal(snapshotTime('changed', [record('same')], now), now);
  assert.equal(snapshotTime('same', ['Snapshot fingerprint: `same`'], now), now);
  assert.equal(snapshotTime('same', [record('same').replace(old, 'invalid')], now), now);
});

test('reconciliation retains identical output before and after snapshot merge', async () => {
  const {run} = require('../scripts/roadmap-sync.cjs');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const cwd = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-freshness-'));
  const original = {'release.json': JSON.stringify({nextVersion:'2.4.0'}), 'ROADMAP.md':'Narrative\n<!-- roadmap-sync:start -->\nold\n<!-- roadmap-sync:end -->',
    'backlog/roadmap-status.md':'old'};
  let pending;
  const github = {paginate:async()=>[],rest:{issues:{listForRepo:()=>{},get:async()=>({data:{
    title:'Issue',state:'open',labels:[{name:'type:story'}]}})},repos:{
    getBranch:async()=>({data:{commit:{sha:'base'}}}),
    getContent:async({ref,path})=>{
      if(ref!=='base' && !pending) throw Object.assign(Error('missing'),{status:404});
      return {data:{type:'file',encoding:'base64',content:Buffer.from((ref==='base'?original:pending)[path]).toString('base64')}};
    }}}};
  const core = {summary:{addRaw(){return this;},async write(){}}};
  const args = {github,graphql:async(q,a)=>page(a.number===11?78:75),core,preview:true};
  try {
    process.chdir(dir);
    assert.equal((await run(args)).changed,true);
    const read = () => ({'ROADMAP.md':fs.readFileSync('roadmap-sync-preview/roadmap.md','utf8'),
      'backlog/roadmap-status.md':fs.readFileSync('roadmap-sync-preview/status.md','utf8')});
    pending = read();
    assert.match(pending['ROADMAP.md'], /Snapshot updated at: .*Z \(UTC\)/);
    assert.equal((await run(args)).changed,true);
    assert.deepEqual(read(),pending);
    Object.assign(original,pending);
    assert.equal((await run(args)).changed,false);
    assert.deepEqual(read(),pending);
    // Closing an obsolete generated proposal must use only the dedicated writer.
    const calls = [];
    github.rest.pulls = {list:()=>{}, update:()=>{throw Error('Reader must not write');}};
    github.paginate = async (method) => method === github.rest.pulls.list ?
      [{number:42,body:'<!-- roadmap-sync:v1 -->'}] : [];
    const writer = {rest:{pulls:{update:async args=>calls.push(args)}}};
    assert.equal((await run({...args,writer,preview:false})).changed,false);
    assert.deepEqual(calls.map(x=>[x.pull_number,x.state]),[[42,'closed']]);
  } finally { process.chdir(cwd); fs.rmSync(dir,{recursive:true,force:true}); }
});

 test('release gaps are reported without assigning or changing milestones', () => {
  const data=fixture(); delete data.issues[0].milestone;
  data.issues[1].milestone={number:1,title:'Historical',state:'closed'};
  const before=JSON.stringify(data), report=render(data,'2.4.0');
  assert.ok(report.warnings.some(x=>x.includes('no release milestone')));
  assert.ok(report.warnings.some(x=>x.includes('open issue in closed milestone')));
  assert.equal(JSON.stringify(data),before);
});
test('version mismatch includes release-level tasks but not historical completed releases', () => {
  const data=fixture(); data.sprint.push({number:1383,Status:'Todo'});
  data.issues[1].milestone={number:35,title:'v2.4.0 — Release',state:'open'};
  assert.ok(render(data,'2.3.1').warnings.some(x=>x.includes('nextVersion')));
  assert.ok(!render(data,'2.4.0').warnings.some(x=>x.includes('nextVersion')));
  assert.notEqual(render(data,'2.3.1').digest,render(data,'2.4.0').digest);
  assert.match(render(data,'2.4.0').register,/milestone\/35/);
});
test('unscheduled research and archived sprint items need no release assignment', () => {
  const data=fixture(); delete data.issues[0].milestone; data.sprint[0].archived=true;
  assert.ok(!render(data,'2.4.0').warnings.some(x=>x.includes('no release milestone')));
});

test('invalid or unavailable manifest stops reconciliation before publication', async () => {
  const {run}=require('../scripts/roadmap-sync.cjs');
  for (const content of ['{}', '{broken']) {
    const github={paginate:async()=>[],rest:{issues:{listForRepo:()=>{},get:async()=>({data:{title:'Issue',state:'open',labels:[]}})},repos:{getBranch:async()=>({data:{commit:{sha:'base'}}}),getContent:async()=>({data:{type:'file',encoding:'base64',content:Buffer.from(content).toString('base64')}})}}};
    await assert.rejects(run({github,writer:{},graphql:async(q,a)=>page(a.number),core:{},preview:false}));
  }
});

test('release-specific sprint calendars render alongside retained legacy history', () => {
  const data = fixture();
  data.issues[1].milestone = {number:38,title:'v2.5.0',state:'open'};
  data.sprint.push({number:1383,Status:'Todo','v2.5 Sprint':'Sprint 4'});
  const before = JSON.stringify(data), result = render(data, '2.5.0');
  assert.match(result.summary, /Sprint 1.*Closed/);
  assert.match(result.summary, /Sprint 4.*Residual/);
  assert.deepEqual(result.warnings, []);
  assert.equal(JSON.stringify(data), before);
});
test('release-specific calendar still checks milestones and exposes conflicting assignments', () => {
  const data = fixture();
  data.sprint.push({number:1383,Status:'Todo',Sprint:'Sprint 3','v2.5 Sprint':'Sprint 4'});
  const result = render(data);
  assert.ok(result.warnings.some(x=>x.includes('assigned sprint has no release milestone')));
  assert.ok(result.warnings.some(x=>x.includes('multiple sprint calendars')));
  assert.match(result.summary, /Sprint 3 \/ Sprint 4/);
});

 test('publication fails closed without a distinct writer before any reads', async () => {
  const {run} = require('../scripts/roadmap-sync.cjs');
  const github = {};
  for (const writer of [undefined, github]) {
    await assert.rejects(run({github, writer, preview:false}), /Dedicated roadmap writer client required/);
  }
});
