const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
test('scheduled entry points use one tested engine without issue body interpolation',()=>{
 for(const name of ['weekly-triage-automation','sprint-management','verify-completion-claims']){
  const text=fs.readFileSync(path.join(__dirname,`../.github/workflows/${name}.yml`),'utf8');
  assert.match(text,/uses: \.\/\.github\/workflows\/planning-review.yml/);
  assert.doesNotMatch(text,/steps\.triage-data\.outputs|task_description|issues\.close/);
 }
});
test('engine keeps repository content out of shell arguments and defaults to preview',()=>{
 const text=fs.readFileSync(path.join(__dirname,'../.github/workflows/planning-review.yml'),'utf8');
 assert.match(text,/default: true/);assert.match(text,/persist-credentials: false/);
 assert.match(text,/process.env.ISSUE_NUMBER/);assert.doesNotMatch(text,/run:.*\$\{\{/);
});

test('planning uses the project credential for GraphQL and retains the repository client', async () => {
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/planning-review.yml'), 'utf8');
  const scriptMatch = workflow.match(/          script: \|\n([\s\S]*?)(?=      - uses:)/);
  assert.ok(scriptMatch, 'planning script must be present');
  const script = scriptMatch[1].split('\n').map(line => line.replace(/^ {12}/, '')).join('\n');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const compile = code => new AsyncFunction('github', 'getOctokit', 'core', 'require', 'process', code);
  const execute = compile(script);
  const projectToken = 'synthetic-project-read-token';
  const repositoryClient = {
    graphql: {
      defaults() {
        throw new Error('Repository client must not supply project authentication');
      }
    }
  };
  const projectGraphql = async () => ({ viewer: { login: 'project-reader' } });
  let clientCreations = 0;
  let engineCalls = 0;
  const getOctokit = token => {
    assert.equal(token, projectToken);
    clientCreations++;
    return { graphql: projectGraphql };
  };
  const requireEngine = modulePath => {
    assert.equal(modulePath, './scripts/planning-automation.cjs');
    return {
      async run(options) {
        engineCalls++;
        assert.equal(options.github, repositoryClient);
        assert.equal(options.graphql, projectGraphql);
        assert.equal(options.preview, true);
        assert.equal(options.issueNumber, null);
        assert.deepEqual(await options.graphql(), { viewer: { login: 'project-reader' } });
      }
    };
  };
  await execute(repositoryClient, getOctokit, {}, requireEngine, {
    env: { PROJECT_TOKEN: projectToken, PREVIEW: 'true', ISSUE_NUMBER: '' }
  });
  assert.equal(clientCreations, 1);
  assert.equal(engineCalls, 1);
  await assert.rejects(
    execute(repositoryClient, getOctokit, {}, requireEngine, {
      env: { PROJECT_TOKEN: '', PREVIEW: 'false', ISSUE_NUMBER: '' }
    }),
    /ROADMAP_PROJECT_TOKEN required/
  );
  await assert.rejects(
    execute(repositoryClient, getOctokit, {}, requireEngine, {
      env: { PROJECT_TOKEN: projectToken, PREVIEW: 'true', ISSUE_NUMBER: 'invalid' }
    }),
    /Invalid issue number/
  );
  assert.equal(clientCreations, 1);
  assert.equal(engineCalls, 1);

  const previewWorkflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/planning-review-preview.yml'), 'utf8');
  const previewScript = previewWorkflow.match(/          script: \|\n([\s\S]*?)(?=      - uses:)/);
  assert.ok(previewScript, 'read-only planning script must be present');
  const previewExecute = compile(previewScript[1].split('\n').map(line => line.replace(/^ {12}/, '')).join('\n'));
  // Preview behavior must not depend on any caller-supplied PREVIEW/ISSUE_NUMBER.
  for (const value of ['true', 'false', '', 'unexpected']) {
    await previewExecute(repositoryClient, getOctokit, {}, requireEngine, {
      env: { PROJECT_TOKEN: projectToken, PREVIEW: value, ISSUE_NUMBER: '123' }
    });
  }
  await assert.rejects(
    previewExecute(repositoryClient, getOctokit, {}, requireEngine, { env: { PROJECT_TOKEN: '' } }),
    /ROADMAP_PROJECT_TOKEN required/
  );
  assert.equal(clientCreations, 5);
  assert.equal(engineCalls, 5);
});

const readWorkflow = name => fs.readFileSync(path.join(__dirname, `../.github/workflows/${name}.yml`), 'utf8');

test('sprint and triage manual entry points always preview; schedules alone publish', () => {
  for (const [workflow, job, cron] of [
    ['sprint-management', 'prepare-sprint', "0 9 * * 1"],
    ['weekly-triage-automation', 'prepare-triage', "0 14 * * 2"]
  ]) {
    const source = readWorkflow(workflow);
    assert.ok(source.includes(`cron: '${cron}'`));
    assert.match(source, /  workflow_dispatch:\npermissions:\n  contents: read\njobs:\n/);
    assert.doesNotMatch(source, /inputs\.preview/);
    const [manual, scheduled] = source.split(`  ${job}:\n`);
    assert.ok(manual.includes(`  ${job}-preview:\n`));
    assert.match(manual, /if: github\.event_name == 'workflow_dispatch'\n    permissions:\n      contents: read\n      issues: read\n    uses: \.\/\.github\/workflows\/planning-review-preview\.yml/);
    assert.doesNotMatch(manual, /issues: write/);
    assert.match(scheduled, /if: github\.event_name == 'schedule'\n    permissions:\n      contents: read\n      issues: write\n    uses: \.\/\.github\/workflows\/planning-review\.yml\n    with:\n      preview: false/);
  }
});

test('manual publication requires a successful read-only authorization job and default branch', () => {
  const source = readWorkflow('planning-publish-digest');
  assert.match(source, /  workflow_dispatch:\npermissions:\n  contents: read\njobs:\n/);
  const [gate, publish] = source.split('  publish-digest:\n');
  assert.match(gate, /  authorize-publication:[\s\S]*?permissions:\n      contents: read/);
  assert.match(gate, /REQUESTED_REF: \$\{\{ github\.ref \}\}/);
  assert.match(gate, /DEFAULT_BRANCH: \$\{\{ github\.event\.repository\.default_branch \}\}/);
  assert.match(gate, /-z "\$DEFAULT_BRANCH" \|\| "\$REQUESTED_REF" != "refs\/heads\/\$DEFAULT_BRANCH"/);
  assert.match(gate, /exit 2/);
  assert.doesNotMatch(gate, /issues: write|secrets\./);
  assert.match(publish, /needs: authorize-publication/);
  assert.match(publish, /if: github\.event_name == 'workflow_dispatch' && github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
  assert.match(publish, /permissions:\n      contents: read\n      issues: write\n    uses: \.\/\.github\/workflows\/planning-review\.yml\n    with:\n      preview: false/);
});

test('both reusable workflows retain the report artifacts and preview has no write permission', () => {
  const preview = readWorkflow('planning-review-preview');
  const publish = readWorkflow('planning-review');
  assert.match(preview, /permissions:\n  contents: read\n  issues: read/);
  assert.doesNotMatch(preview, /issues: write|inputs\.preview|process\.env\.PREVIEW/);
  for (const workflow of [preview, publish]) {
    assert.match(workflow, /group: planning-decision-digest\n  cancel-in-progress: false/);
    assert.match(workflow, /ref: \$\{\{ github\.event\.repository\.default_branch \}\}\n          persist-credentials: false/);
    assert.match(workflow, /name: planning-preview-\$\{\{ github\.run_id \}\}\n          path: planning-preview\/\n          if-no-files-found: ignore\n          retention-days: 14/);
    assert.match(workflow, /run: node --test tests\/planning-automation\.test\.cjs/);
  }
  const acceptance = readWorkflow('verify-completion-claims');
  assert.match(acceptance,/workflow_dispatch:\n  issue_comment:/);
  assert.doesNotMatch(acceptance,/inputs\.(?:issue_number|preview)/);
  assert.match(acceptance,/reconcile-preview:[\s\S]*?if: github\.event_name == 'workflow_dispatch'[\s\S]*?issues: read[\s\S]*?planning-review-preview\.yml/);
  assert.match(acceptance,/reconcile:[\s\S]*?if: github\.event_name == 'schedule'[\s\S]*?issues: write[\s\S]*?preview: false/);
});


test('issue-specific acceptance inspection is authorized, exact and always read-only',async()=>{
  const workflow=readWorkflow('verify-completion-claims');
  const inspect=workflow.split('  inspect-issue:')[1];
  assert.match(inspect,/github.event_name == 'issue_comment'/);
  assert.match(inspect,/!github.event.issue.pull_request/);
  assert.match(inspect,/github.event.comment.body == '\/acceptance-inspect'/);
  assert.match(inspect,/permissions:\n      contents: read\n      issues: read/);
  assert.doesNotMatch(inspect,/issues: write/);
  const code=inspect.match(/          script: \|\n([\s\S]*?)(?=      - uses:)/)[1]
    .split('\n').map(line=>line.replace(/^ {12}/,'')).join('\n');
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const execute=new AsyncFunction('context','github','core','getOctokit','require','process',code);
  const repositoryClient={rest:{repos:{getCollaboratorPermissionLevel:async({username})=>({
    data:{permission:username==='writer'?'write':'read'}
  })}}};
  const graphql=async()=>({});
  let engineCalls=0;
  const requireEngine=name=>{
    assert.equal(name,'./scripts/planning-automation.cjs');
    return {run:async options=>{
      engineCalls++;
      assert.equal(options.preview,true);
      assert.equal(options.issueNumber,456);
      assert.equal(options.github,repositoryClient);
      assert.equal(options.graphql,graphql);
    }};
  };
  const projectClient=token=>{assert.equal(token,'fixture');return {graphql};};
  const issue={number:456};
  const comment={body:'/acceptance-inspect',author_association:'OWNER',user:{login:'fixture-owner'}};
  const context={eventName:'issue_comment',repo:{owner:'fixture-owner',repo:'fixture'},payload:{issue,comment,action:'created'}};
  const run=(value,env={PROJECT_TOKEN:'fixture',ISSUE_NUMBER:'999',PREVIEW:'false'})=>
    execute(value,repositoryClient,{},projectClient,requireEngine,{env});
  await run(context);
  await run({...context,payload:{...context.payload,comment:{...comment,author_association:'COLLABORATOR',user:{login:'writer'}}}});
  for (const invalid of [
    {eventName:'workflow_dispatch'},
    {payload:{...context.payload,action:'edited'}},
    {payload:{...context.payload,comment:{...comment,author_association:'NONE'}}},
    {payload:{...context.payload,comment:{...comment,body:'/acceptance-inspect 999'}}},
    {payload:{...context.payload,issue:{...issue,pull_request:{}}}},
    {payload:{...context.payload,issue:{number:'456'}}},
    {payload:{...context.payload,issue:{number:0}}},
  ]) await assert.rejects(run({...context,...invalid}),/not authorized/);
  await assert.rejects(run({...context,payload:{...context.payload,comment:{...comment,
    author_association:'COLLABORATOR',user:{login:'reader'}}}}),/requires repository write access/);
  await assert.rejects(run(context,{PROJECT_TOKEN:''}),/ROADMAP_PROJECT_TOKEN required/);
  assert.equal(engineCalls,2);
});
