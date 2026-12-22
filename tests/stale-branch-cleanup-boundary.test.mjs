import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const yaml = fs.readFileSync(new URL('../.github/workflows/stale_branch_cleanup.yml', import.meta.url),'utf8');
const source = yaml.split('          script: |\n')[1].split('\n').map(line=>line.slice(12)).join('\n');
const sha = 'a'.repeat(40);
const branch = 'auto/synthetic';
async function execute({max='100',dryRun='false',changed=false,protectedBranch=false,open=false}={}) {
  const deleted=[];
  const warnings=[];
  const summary = {addHeading(){return this},addRaw(){return this},addCodeBlock(){return this},async write(){}};
  const github = {
    graphql: async ()=>({repository:{refs:{pageInfo:{hasNextPage:false},nodes:[{name:branch,target:{oid:sha,committedDate:'2000-01-01'}}]}}}),
    paginate: async ()=>[],
    rest:{
      repos:{get:async()=>({data:{default_branch:'main'}}),getBranch:async()=>({data:{protected:protectedBranch,commit:{sha:changed?'b'.repeat(40):sha}}})},
      pulls:{list:async()=>({data:open?[{number:1}]:[]})},
      git:{deleteRef:async args=>deleted.push(args.ref)}
    }
  };
  const core={summary,warning:x=>warnings.push(x),info(){},setFailed:message=>{throw new Error(message)}};
  await vm.runInNewContext('(async()=>{'+source+'})()',{
    github,core,context:{repo:{owner:'fixture',repo:'fixture'}},process:{env:{DRY_RUN:dryRun,MAX_DELETIONS:max}}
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
