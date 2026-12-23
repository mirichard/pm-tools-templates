'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {snapshotTime, cell, replaceBlock, projectItems, collect, render, publish} = require('../scripts/roadmap-sync.cjs');
const workflow = require('node:fs').readFileSync(
  require('node:path').join(__dirname, '../.github/workflows/roadmap-sync.yml'), 'utf8'
);

const fs = require('node:fs');
const path = require('node:path');
const livePath = path.join(__dirname, '../.github/workflows/roadmap-sync-live.yml');
const live = fs.existsSync(livePath) ? fs.readFileSync(livePath, 'utf8') : '';
function job(source, name) {
  const block = source.split(new RegExp('^  ' + name + ':\\n', 'm'))[1];
  assert.ok(block, 'missing workflow job ' + name);
  return block.split(/^  [a-z-]+:$/m)[0].trimEnd();
}

test('main pushes and automatic events reconcile, pull requests only run validation', () => {
  assert.doesNotMatch(workflow, /^  pull_request_target:/m);
  const push = workflow.match(/^  push:\n((?:    [^\n]*\n)+)/m);
  assert.ok(push, 'expected a push trigger');
  assert.equal(push[1].trim(), 'branches: [main]');
  assert.match(workflow, /^  issues:\n    types: \[opened, edited, closed, reopened, labeled, unlabeled, transferred, deleted\]/m);
  assert.match(workflow, /^  schedule:\n    - cron: '41 \*\/6 \* \* \*'/m);
  assert.match(workflow, /^  repository_dispatch:\n    types: \[roadmap-project-changed\]/m);
  assert.match(workflow, /^  pull_request:\n    paths:\n/m);
  assert.match(workflow, /- '\.github\/workflows\/roadmap-sync-live\.yml'/);
  assert.match(job(workflow, 'authorize'), /if: github\.event_name != 'pull_request'/);
  assert.match(job(workflow, 'reconcile'), /if: github\.event_name != 'workflow_dispatch' && needs\.authorize\.outputs\.authorized == 'true'/);
});

test('manual preview and publication are distinct fixed operations', () => {
  for (const source of [workflow, live]) {
    assert.match(source, /  workflow_dispatch:\n\npermissions:\n  contents: read/);
    assert.doesNotMatch(source, /workflow_call:|inputs\./);
  }
  assert.match(live, /on:\n  workflow_dispatch:\n\npermissions:/);
  const preview = job(workflow, 'preview');
  assert.match(preview, /if: github\.event_name == 'workflow_dispatch' && needs\.authorize\.outputs\.authorized == 'true'/);
  assert.match(preview, /preview: true/);
  assert.doesNotMatch(preview, /secrets\.|create-github-app-token|ROADMAP_APP_PRIVATE_KEY|ROADMAP_WRITE_TOKEN|getOctokit|: write\b|write-all/);
  assert.match(job(live, 'reconcile'), /if: github\.event_name == 'workflow_dispatch' && needs\.authorize\.outputs\.authorized == 'true'/);
});

test('read-only validation checks both public boards before authorizing any writer', () => {
  for (const source of [workflow, live]) {
    const validation = job(source, 'test');
    assert.deepEqual(source.match(/secrets\.\w+/g), ['secrets.ROADMAP_APP_PRIVATE_KEY']);
    assert.doesNotMatch(source, /Require Projects read credential|PROJECT_TOKEN/);
    assert.match(validation, /^    permissions:\n      contents: read\n      issues: read\n      pull-requests: read\n    steps:/m);
    assert.match(validation, /persist-credentials: false/);
    assert.match(validation, /node --test tests\/roadmap-sync\.test\.cjs\s+- name: Verify public roadmap and sprint issue reads/);
    assert.match(validation, /uses: actions\/github-script@[a-f0-9]{40}/);
    assert.match(validation, /github-token: \$\{\{ github\.token \}\}/);
    assert.match(validation, /await require\('\.\/scripts\/roadmap-sync\.cjs'\)\.readBoards\(github\.graphql, core\);/);
    assert.doesNotMatch(validation, /getOctokit|create-github-app-token|ROADMAP_WRITE_TOKEN|environment:|continue-on-error:|\.run\(/);
  }
});

test('authorization precedes use of writer credentials and requires the exact default branch and repository', () => {
  for (const source of [workflow, live]) {
    const validation = job(source, 'test');
    const authorize = job(source, 'authorize');
    assert.doesNotMatch(validation + authorize, /secrets\.|: write\b|write-all/);
    assert.equal(job(workflow, 'test'), validation);
    assert.match(authorize, /needs: test/);
    assert.match(authorize, /context\.repo\.owner !== 'mirichard' \|\| context\.repo\.repo !== 'pm-tools-templates'/);
    assert.match(authorize, /context\.ref !== 'refs\/heads\/main'/);
    assert.match(authorize, /await github\.rest\.repos\.get\(context\.repo\)/);
    assert.match(authorize, /data\.full_name !== 'mirichard\/pm-tools-templates' \|\| data\.default_branch !== 'main'/);
    assert.match(authorize, /data\.private !== false/);
    assert.match(authorize, /core\.setOutput\('authorized', 'true'\)/);
    assert.match(job(source, 'reconcile'), /needs: \[test, authorize\]/);
  }
  assert.match(job(live, 'authorize'), /context\.eventName !== 'workflow_dispatch'/);
  assert.match(job(workflow, 'preview'), /needs: \[test, authorize\]/);
});

test('protected environments, concurrency, artifact retention and writer credentials are constrained', () => {
  const auto = job(workflow, 'reconcile');
  const manual = job(live, 'reconcile');
  const preview = job(workflow, 'preview');
  assert.deepEqual(auto.replace("event_name !=", "event_name =="), manual);
  for (const block of [auto, manual, preview]) {
    assert.match(block, /const graphql = github\.graphql;/);
    assert.doesNotMatch(block, /writer\.graphql|authorization:/);
    assert.match(block, /environment: roadmap-sync-writer/);
    assert.match(block, /group: roadmap-sync-\$\{\{ github\.repository \}\}\n      cancel-in-progress: false/);
    assert.match(block, /^    permissions:\n      contents: read\n      issues: read\n      pull-requests: read\n    steps:/m);
    assert.match(block, /uses: actions\/checkout@[a-f0-9]{40}[^\n]*\n        with:\n(?:          #[^\n]*\n)*          ref: refs\/heads\/main\n          persist-credentials: false/);
    assert.match(block, /name: roadmap-sync-preview\n          path: roadmap-sync-preview\/\n          if-no-files-found: ignore\n          retention-days: 14/);
    assert.match(block, /github-token: \$\{\{ github\.token \}\}/);
  }
  for (const block of [auto, manual]) {
    assert.match(block, /uses: actions\/create-github-app-token@[a-f0-9]{40}/);
    assert.match(block, /private-key: \$\{\{ secrets\.ROADMAP_APP_PRIVATE_KEY \}\}/);
    assert.match(block, /permission-contents: write\n          permission-pull-requests: write/);
    assert.match(block, /getOctokit\(process\.env\.ROADMAP_WRITE_TOKEN\)/);
    assert.match(block, /preview: false/);
    assert.doesNotMatch(block, /ROADMAP_PR_TOKEN|permission-issues: write/);
  }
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
const statusField = {__typename:'ProjectV2SingleSelectField',name:'Status'};
function connection(kind, nodes, more=false) {
  return {user:{projectV2:{public:true,[kind]:{pageInfo:{hasNextPage:more,endCursor:more?'next':null},nodes}}}};
}
function page(query, number, more=false, values={f0:{name:'Todo'}}) {
  if (/\bfields\s*\(/.test(query)) return connection('fields',[statusField]);
  return connection('items',[{
    id:'i'+number,isArchived:false,content:{__typename:'Issue',number,repository:{nameWithOwner:'mirichard/pm-tools-templates'}},
    ...values
  }],more);
}
test('projects paginate fields and items independently and preserve both sprint calendars', async () => {
  const calls=[];
  const result=await projectItems(async(q,args)=>{
    assert.doesNotMatch(q,/\bfieldValues\b/);
    if (/\bfields\s*\(/.test(q)) {
      calls.push(['fields',args.cursor]);
      return args.cursor ? connection('fields',[
        {__typename:'ProjectV2IterationField',name:'Sprint'},
        {__typename:'ProjectV2IterationField',name:'v2.5 Sprint'}
      ]) : connection('fields',[{__typename:'ProjectV2Field',name:'Title'},statusField],true);
    }
    calls.push(['items',args.cursor]);
    assert.equal(args.filter,'is:issue repo:mirichard/pm-tools-templates');
    assert.match(q,/\bquery\s*:\s*\$filter\b/);
    assert.match(q,/\bafter\s*:\s*\$cursor\b/);
    assert.match(q,/archivedStates\s*:\s*\[\s*NOT_ARCHIVED\s*,\s*ARCHIVED\s*\]/);
    assert.deepEqual([args.field0,args.field1,args.field2],['Status','Sprint','v2.5 Sprint']);
    assert.equal(q.match(/\bfieldValueByName\s*\(/g)?.length,3);
    assert.match(q,/f2\s*:\s*fieldValueByName\s*\(\s*name\s*:\s*\$field2\s*\)/);
    return args.cursor ? page(q,2,false,{isArchived:true,f0:null,f1:null,f2:{title:'Sprint 7'}}) :
      page(q,1,true,{f0:{name:'Todo'},f1:{title:'Sprint 1'},f2:null});
  },12);
  assert.deepEqual(calls,[['fields',null],['fields','next'],['items',null],['items','next']]);
  assert.deepEqual(result,[{number:1,archived:false,Status:'Todo',Sprint:'Sprint 1'},
    {number:2,archived:true,'v2.5 Sprint':'Sprint 7'}]);
});
test('filtered boards reject missing, duplicate or unexpected items even after a valid page', async () => {
  for (const invalidate of [
    item=>{delete item.id;},
    item=>{item.id='i1';},
    item=>{item.content.number=1;},
    item=>{delete item.isArchived;},
    item=>{item.content=null;},
    item=>{delete item.content;},
    item=>{item.content.number='2';},
    item=>{item.content.repository=null;},
    item=>{item.content.repository.nameWithOwner='other/repository';},
    item=>{item.content={__typename:'PullRequest'};},
    item=>{item.content={__typename:'DraftIssue'};}
  ]) {
    await assert.rejects(projectItems(async(q,{cursor})=>{
      if (!cursor) return page(q,1,true);
      const response=page(q,2);
      invalidate(response.user.projectV2.items.nodes[0]);
      return response;
    },12),/project|issue|item/i);
  }
});
test('INTERNAL errors shrink the failing page without accepting partial data or losing the cursor', async () => {
  const calls=[];
  const result=await projectItems(async(q,{cursor,first})=>{
    if (/\bfields\s*\(/.test(q)) return page(q);
    calls.push([cursor,first]);
    if (!cursor) return page(q,1,true);
    if (first!==1) throw Object.assign(Error('GitHub error'),{errors:[{type:'INTERNAL'}],data:page(q,999)});
    return page(q,2);
  },12);
  assert.deepEqual(calls,[[null,25],['next',25],['next',5],['next',1]]);
  assert.deepEqual(result.map(x=>x.number),[1,2]);
});
test('persistent INTERNAL failures stop at one item and permission errors never retry', async () => {
  for (const types of [['INTERNAL'],['FORBIDDEN'],['INTERNAL','FORBIDDEN']]) {
    const sizes=[];
    await assert.rejects(projectItems(async(q,{first})=>{
      if (/\bfields\s*\(/.test(q)) return page(q);
      sizes.push(first);
      assert.ok(sizes.length<=3);
      throw Object.assign(Error('request failed'),{errors:types.map(type=>({type}))});
    },12),types.includes('FORBIDDEN')?/request failed/:/Project 12 INTERNAL/);
    assert.deepEqual(sizes,types.includes('FORBIDDEN')?[25]:[25,5,1]);
  }
});
test('inaccessible projects, missing fields and malformed pagination fail closed', async () => {
  await assert.rejects(projectItems(async()=>({user:{projectV2:null}}),11),/unavailable/);
  await assert.rejects(projectItems(async()=>{throw Error('denied');},11),/denied/);
  await assert.rejects(projectItems(async()=>connection('fields',[]),11),/Status field unavailable/);
  await assert.rejects(projectItems(async()=>connection('fields',[statusField,statusField]),11),/duplicate/);
  await assert.rejects(projectItems(async q=>page(q,1,false,{}),11),/field value unavailable/);
  await assert.rejects(projectItems(async(q,{cursor})=>page(q,cursor?2:1,true),11),/repeated Project pagination cursor/);
  for (const kind of ['fields','items']) {
    for (const info of [null,{}, {hasNextPage:true,endCursor:null}]) {
      await assert.rejects(projectItems(async q=>{
        const response=page(q,1), link=response.user.projectV2[kind];
        if (link) link.pageInfo=info;
        return response;
      },11),/unavailable|pagination cursor/);
    }
  }
});
test('workflow read check queries both public projects without a writer', async () => {
  const {readBoards}=require('../scripts/roadmap-sync.cjs');
  const seen=new Set();
  await readBoards(async(q,{number})=>{
    assert.match(q,/\bpublic\b/);
    if (/\bitems\s*\(/.test(q)) seen.add(number);
    return page(q,1);
  },{info(){}});
  assert.deepEqual(seen,new Set([11,12]));
});
test('collector stops immediately when either board is private or omits visibility', async () => {
  for (const number of [11,12]) {
    for (const kind of ['fields','items']) {
      for (const visibility of [false,undefined]) {
        let stopped=false;
        await assert.rejects(collect({},async(q,args)=>{
          assert.equal(stopped,false,'unexpected read after invalid visibility');
          assert.match(q,/\bpublic\b/);
          const response=page(q,1), board=response.user.projectV2;
          if (args.number===number && board[kind]) {
            stopped=true;
            if (visibility===undefined) delete board.public;
            else board.public=visibility;
          }
          return response;
        }),new RegExp('Project '+number+' is not public or unavailable'));
        assert.equal(stopped,true);
      }
    }
  }
});
test('collector uses all-open paginated list and includes retained closed items; excludes PRs', async () => {
  const reads=[];
  const github={paginate:async()=>[{number:2000},{number:2001,pull_request:{}}],rest:{issues:{listForRepo:()=>{},get:async({issue_number})=>{
    reads.push(issue_number);return {data:{title:'Issue',state:'closed',state_reason:'completed',labels:[{name:'type:story'}],parent_issue_url:'https://api.github.com/repos/mirichard/pm-tools-templates/issues/319'}};
  }}}};
  const result=await collect(github,async(q,args)=>page(q,args.number===11?78:75));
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
  const args = {github,graphql:async(q,a)=>page(q,a.number===11?78:75),core,preview:true};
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
    await assert.rejects(run({github,writer:{},graphql:async(q,a)=>page(q,a.number),core:{},preview:false}));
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
