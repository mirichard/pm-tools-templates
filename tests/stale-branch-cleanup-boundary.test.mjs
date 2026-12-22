import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const workflow = fileURLToPath(new URL('../.github/workflows/stale_branch_cleanup.yml',import.meta.url));
const liveWorkflow = fileURLToPath(new URL('../.github/workflows/stale-branch-cleanup-live.yml',import.meta.url));
function parseWorkflow(path) {
  const parsed = spawnSync('python3',['-c','import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))',path],
    {encoding:'utf8'});
  assert.equal(parsed.status,0,parsed.stderr);
  return JSON.parse(parsed.stdout);
}
const definition = parseWorkflow(workflow);
const liveDefinition = parseWorkflow(liveWorkflow);
const {jobs} = definition;
const actionStep = job=>job.steps.find(step=>step.uses?.startsWith('actions/github-script@'));
const source = actionStep(jobs.cleanup).with.script;
const require = createRequire(import.meta.url);
const shared = require('../scripts/stale-branch-cleanup.cjs');
const sha = 'a'.repeat(40);
const branch = 'auto/synthetic';
async function execute({max='100',dryRun='false',changed=false,protectedBranch=false,open=false,
  liveAuthorization='true',ref='refs/heads/main',eventName='workflow_dispatch',defaultBranch='main',deleted=[]}={}) {
  const warnings=[];
  const summary = {addHeading(){return this},addRaw(){return this},addCodeBlock(){return this},async write(){}};
  const github = {
    graphql: async ()=>({repository:{refs:{pageInfo:{hasNextPage:false},nodes:[{name:branch,target:{oid:sha,committedDate:'2000-01-01'}}]}}}),
    paginate: async ()=>[],
    rest:{
      repos:{get:async()=>({data:{default_branch:defaultBranch}}),getBranch:async()=>({data:{protected:protectedBranch,commit:{sha:changed?'b'.repeat(40):sha}}})},
      pulls:{list:async()=>({data:open?[{number:1}]:[]})},
      git:{deleteRef:async args=>deleted.push(args.ref)}
    }
  };
  const core={summary,warning:x=>warnings.push(x),info(){},setFailed:message=>{throw new Error(message)}};
  await vm.runInNewContext('(async()=>{'+source+'})()',{
    require:name=>{assert.equal(name,'./scripts/stale-branch-cleanup.cjs');return shared;},
    github,core,context:{repo:{owner:'fixture',repo:'fixture'},ref,eventName},process:{env:{DRY_RUN:dryRun,MAX_DELETIONS:max,LIVE_CLEANUP_AUTHORIZED:liveAuthorization}}
  });
  return {deleted,warnings};
}
test('zero does not delete any branch',async()=>assert.deepEqual((await execute({max:'0'})).deleted,[]));
for (const max of ['-1','1x','1.5','NaN','1001','99999999999999999999']) {
  test('invalid destructive cap is rejected: '+max,async()=>assert.rejects(execute({max}),/integer from 0 through 1000/));
}
test('dry run never deletes',async()=>assert.deepEqual((await execute({dryRun:'true'})).deleted,[]));
test('unchanged ordinary eligible branch is deleted only in synthetic live mock',async()=>assert.deepEqual((await execute({max:'1'})).deleted,['heads/'+branch]));
for (const options of [{changed:true},{protectedBranch:true},{open:true}]) {
  test('recheck leaves a changed/protected/PR branch alone: '+Object.keys(options)[0],async()=>{
    const {deleted,warnings}=await execute(options);
    assert.deepEqual(deleted,[]); assert.equal(warnings.length,1);
  });
}

test('dry-run preview never needs a write-scoped token and shares the tested script',()=>{
  assert.ok(jobs.preview,'Expected dedicated least-privilege preview job');
  assert.equal(definition.permissions.contents,'read');
  assert.deepEqual(jobs.preview.permissions,{'contents':'read','pull-requests':'read'});
  assert.deepEqual(jobs.cleanup.permissions,{'contents':'write','pull-requests':'read'});
  assert.deepEqual(jobs.preview.steps.map(step=>step.with),jobs.cleanup.steps.map(step=>step.with));
  assert.deepEqual(liveDefinition.jobs.cleanup,jobs.cleanup);
  assert.equal(actionStep(jobs.preview).env.DRY_RUN,'true');
  assert.equal(actionStep(jobs.cleanup).env.DRY_RUN,'false');
  assert.equal(actionStep(jobs.preview).env.MAX_DELETIONS,undefined);
  assert.equal(actionStep(jobs.cleanup).env.MAX_DELETIONS,undefined);
  assert.equal(require('../.github/stale-branch-cleanup-policy.json').maxDeletions,100);
  assert.equal(definition.true.workflow_dispatch,null);
  assert.equal(liveDefinition.true.workflow_dispatch,null);
  assert.equal(liveDefinition.true.schedule,undefined);
  assert.equal(liveDefinition.jobs.preview,undefined);
  assert.deepEqual(liveDefinition.jobs.authorize.permissions,{'contents':'read'});
  for(const job of [jobs.preview,jobs.cleanup]){
    const checkout=job.steps.find(step=>step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with['persist-credentials'],false);
    assert.equal(checkout.with.ref,'\${{ github.sha }}');
    assert.match(actionStep(job).with.script,/cleanupStaleBranches/);
  }
  assert.equal(jobs.preview.env.LIVE_CLEANUP_AUTHORIZED,'false');
  assert.equal(jobs.cleanup.env.LIVE_CLEANUP_AUTHORIZED,'true');
  assert.deepEqual(jobs.authorize.permissions,{'contents':'read'});
  assert.equal(jobs.cleanup.needs,'authorize');
});

function evaluateExpression(value, context) {
  const expression=value.trim().replace(/^\$\{\{\s*|\s*\}\}$/g,'');
  return vm.runInNewContext(expression,{
    ...context,format:(pattern,value)=>pattern.replace('{0}',String(value))
  });
}
function evaluateGate(job,context){return evaluateExpression(job.if,context)}

async function authorizeLive({ref,eventName,defaultBranch,manual=false}) {
  const outputs = {};
  const source = (manual ? liveDefinition.jobs : jobs).authorize.steps[0].with.script;
  await vm.runInNewContext('(async()=>{'+source+'})()',{
    github:{rest:{repos:{get:async()=>({data:{default_branch:defaultBranch}})}}},
    core:{setOutput:(key,value)=>{outputs[key]=value}},
    context:{repo:{owner:'fixture',repo:'fixture'},ref,eventName}
  });
  return outputs;
}

test('fixed preview entry cannot become destructive, scheduled opt-in retains exact-branch preflight',async()=>{
  for(const [event,ref,liveVar,explicitLive,allowLive,defaultBranch='main'] of [
    ['workflow_dispatch','refs/heads/main','true',false,false],
    ['workflow_dispatch','refs/heads/main','false',false,false],
    ['workflow_dispatch','refs/heads/feature','true',false,false],
    ['schedule','refs/heads/main','',false,false],
    ['schedule','refs/heads/main','true',true,true],
    ['schedule','refs/heads/feature','true',true,false],
    ['schedule','refs/heads/MAIN','true',true,false],
    ['schedule','refs/tags/main','true',true,false],
    ['schedule','refs/heads/trunk','true',true,true,'trunk'],
  ]) {
    const context={github:{event_name:event,ref}, vars:{STALE_BRANCH_CLEANUP_LIVE:liveVar}};
    assert.equal(evaluateGate(jobs.authorize,context),explicitLive,[event,ref,liveVar].join());
    assert.equal(evaluateGate(jobs.preview,context),!explicitLive,[event,ref,liveVar].join());
    let result='skipped', outputs={};
    if(explicitLive) {
      if(allowLive) {
        outputs=await authorizeLive({ref,eventName:event,defaultBranch});
        assert.deepEqual(outputs,{live_authorized:'true'});
        result='success';
      } else {
        await assert.rejects(authorizeLive({ref,eventName:event,defaultBranch}),/current default branch/);
        result='failure';
      }
    }
    assert.equal(evaluateGate(jobs.cleanup,{needs:{authorize:{result,outputs}}}),allowLive);
  }
  for (const eventName of ['push','workflow_dispatch']) {
    await assert.rejects(authorizeLive({eventName,ref:'refs/heads/main',defaultBranch:'main'}),/not authorized/);
  }
  assert.equal(evaluateGate(jobs.cleanup,{needs:{authorize:{result:'failure',outputs:{live_authorized:'true'}}}}),false);
  assert.equal(evaluateGate(jobs.cleanup,{needs:{authorize:{result:'success',outputs:{}}}}),false);
});

test('manual apply entry authorizes only a default-branch dispatch',async()=>{
  const manual=true;
  const eventName='workflow_dispatch', defaultBranch='main';
  const outputs=await authorizeLive({ref:'refs/heads/main',eventName,defaultBranch,manual});
  assert.deepEqual(outputs,{live_authorized:'true'});
  assert.equal(evaluateGate(liveDefinition.jobs.cleanup,{needs:{authorize:{result:'success',outputs}}}),true);
  for(const ref of ['refs/heads/feature','refs/tags/main','refs/heads/MAIN']) {
    await assert.rejects(authorizeLive({ref,eventName,defaultBranch,manual}),/current default branch/);
  }
  for(const eventName of ['schedule','push']) {
    await assert.rejects(authorizeLive({ref:'refs/heads/main',eventName,defaultBranch,manual}),/not authorized/);
  }
});

test('live script refuses arbitrary ref, missing job authorization and unrelated events before any deletion',async()=>{
  for(const options of [{ref:'refs/heads/feature'},{ref:'refs/tags/main'},{ref:'refs/heads/MAIN'},
    {liveAuthorization:'false'},{liveAuthorization:''},{eventName:'push'},
    {defaultBranch:'trunk'}]) {
    const deleted=[];
    await assert.rejects(execute({...options,deleted}),/Live branch cleanup.*(?:authorized|default branch)/);
    assert.deepEqual(deleted,[]);
  }
});

test('read-only preview remains permitted on other refs and opted-in scheduled live retains safeguards',async()=>{
  assert.deepEqual((await execute({dryRun:'true',liveAuthorization:'false',ref:'refs/heads/feature'})).deleted,[]);
  assert.deepEqual((await execute({eventName:'schedule',max:'1'})).deleted,['heads/'+branch]);
  assert.deepEqual((await execute({ref:'refs/heads/trunk',defaultBranch:'trunk',max:'1'})).deleted,['heads/'+branch]);
});
