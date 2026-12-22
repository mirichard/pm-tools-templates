const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const local = createRequire(path.resolve(__dirname, '..', 'PM Tools Templates - Q3 2025 Delivery Cycle', 'Implementation', 'template-selector', 'backend', 'server.js'));

test('cache retains recent bounded entries and refuses oversized keys', () => {
  const { getCachedData, setCacheData } = local('./services/cacheService');
  setCacheData('start', 1);
  for (let i = 0; i < 300; i++) setCacheData('fixture-' + i, i);
  assert.equal(getCachedData('start'), null);
  assert.equal(getCachedData('fixture-299'), 299);
  setCacheData('x'.repeat(4097), 2);
  assert.equal(getCachedData('x'.repeat(4097)), null);
  setCacheData('expired', 3, 0);
  assert.equal(getCachedData('expired'), null);
  setCacheData('fixture-299', 'updated');
  assert.equal(getCachedData('fixture-299'), 'updated');
});
test('analytics maps own keys and does not export internal error text or stacks', () => {
  const {logSearchQuery, logPerformance, logError, getAnalytics, getSearchAnalytics} = local('./services/analyticsService');
  logSearchQuery('constructor', JSON.parse('{"__proto__":"synthetic"}'), 1);
  logSearchQuery('ordinary search', {category:'planning'}, 2);
  logPerformance('__proto__', 10);
  const error = new Error('synthetic-private-error');
  logError(error, 'fixture');
  const summary = getAnalytics();
  assert.equal(summary.topSearchQueries.find(x => x.query === 'constructor').count, 1);
  assert.equal(summary.performanceStats.__proto__.count, 1);
  assert.equal(summary.performanceStats.__proto__.avgDuration, 10);
  assert.equal(getSearchAnalytics().filterUsage.__proto__, 1);
  assert.ok(!JSON.stringify(summary).includes('synthetic-private-error'));
  assert.ok(!Object.hasOwn(summary.recentErrors[0], 'stack'));
  assert.equal(summary.recentErrors[0].context, 'fixture');
});
test('normal analytics and bounded user text remain available', () => {
  const {logAPICall,logSearchQuery,getAnalytics}=local('./services/analyticsService');
  for(let i=0;i<300;i++) logAPICall('GET','/api/template/'+i);
  for(let i=0;i<4;i++) logAPICall('GET','/api/template/0');
  logSearchQuery('z'.repeat(600));
  const a=getAnalytics();
  assert.equal(a.topEndpoints[0].endpoint, 'GET /api/template/0');
  assert.equal(a.topEndpoints[0].count, 5);
  assert.ok(a.topSearchQueries.every(x=>x.query.length<=256));
});
test('API boundary accepts local proxy/direct clients and only explicitly configured origins', () => {
  const { requestBoundary } = local('./request-boundary');
  const boundary = requestBoundary({});
  assert.equal(boundary.host,'127.0.0.1');
  assert.equal(boundary.permits({host:'localhost:3001',origin:'http://localhost:3000','sec-fetch-site':'same-site'}), true);
  assert.equal(boundary.permits({host:'localhost',origin:'http://localhost','sec-fetch-site':'same-origin'}), true);
  assert.equal(boundary.permits({host:'127.0.0.1:3001'}), true);
  assert.equal(boundary.permits({host:'[::1]:3001'}), true);
  for(const headers of [
    {host:'external.invalid',origin:'http://localhost:3000'},
    {host:'localhost:3001',origin:'https://external.invalid'},
    {host:'localhost:3001',origin:'null'},
    {host:'localhost:3001','sec-fetch-site':'cross-site'},
    {host:'localhost:3001',origin:'http://localhost:3000.external.invalid'},
    {host:'localhost:3001',origin:['http://localhost:3000']},
    {origin:'http://localhost:3000'}
  ]) assert.equal(boundary.permits(headers),false);
  const proxy=requestBoundary({HOST:'0.0.0.0',TEMPLATE_SELECTOR_ALLOWED_ORIGINS:'https://frontend.invalid',TEMPLATE_SELECTOR_ALLOWED_HOSTS:'api.invalid'});
  assert.equal(proxy.permits({host:'api.invalid',origin:'https://frontend.invalid','sec-fetch-site':'cross-site'}),true);
  assert.equal(proxy.permits({host:'api.invalid',origin:'https://other.invalid'}),false);
  assert.throws(()=>requestBoundary({TEMPLATE_SELECTOR_ALLOWED_ORIGINS:'*'}));
  assert.throws(()=>requestBoundary({TEMPLATE_SELECTOR_ALLOWED_HOSTS:'*'}));
});

const fs = require('node:fs');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const archivedRoot = path.resolve(__dirname, '..', 'PM Tools Templates - Q3 2025 Delivery Cycle', 'Implementation', 'template-selector');

function productionWorkflow() {
  const yamlPath=path.join(archivedRoot,'.github','workflows','ci-production.yml');
  const parsed=spawnSync('python3',['-c','import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))',yamlPath],{encoding:'utf8'});
  assert.equal(parsed.status,0,parsed.stderr);
  return JSON.parse(parsed.stdout);
}

test('archived production workflow exposes only fixed validation and preserves actual test/audit/build jobs', () => {
  const workflow=productionWorkflow();
  const triggers=workflow.true;
  assert.deepEqual(triggers.push.branches,['main']);
  assert.equal(triggers.workflow_dispatch,null);
  assert.deepEqual(Object.keys(workflow.jobs),['test','security-scan','build','production-build-review']);
  assert.deepEqual(workflow.jobs.build.needs,['test','security-scan']);
  const scripts=Object.values(workflow.jobs).flatMap(job=>job.steps).map(step=>step.run||'').join('\n');
  for(const command of ['npm test -- --coverage --watchAll=false','npm run test:backend','npm audit --audit-level=moderate','npm run build']){
    assert.ok(scripts.includes(command),command+' must stay in the validation workflow');
  }
  assert.ok(workflow.jobs['security-scan'].steps.some(step=>step.uses?.startsWith('actions/dependency-review-action@')));
  assert.ok(workflow.jobs['security-scan'].steps.some(step=>step.uses?.startsWith('github/codeql-action/init@')));
  assert.ok(workflow.jobs['security-scan'].steps.some(step=>step.uses?.startsWith('github/codeql-action/analyze@')));
  assert.deepEqual(workflow.permissions,{contents:'read'});
  assert.deepEqual(workflow.jobs['production-build-review'].permissions,{contents:'read'});
  assert.equal(workflow.jobs['production-build-review'].if,"github.ref == 'refs/heads/main'");
  assert.equal(workflow.jobs['production-build-review'].needs,'build');
  for(const job of Object.values(workflow.jobs)){
    assert.equal(job.environment,undefined);
    for(const step of job.steps){
      if(step.uses?.startsWith('actions/checkout@')) assert.equal(step.with['persist-credentials'],false);
    }
  }
  assert.doesNotMatch(scripts,/Rollback completed|Blue-green deployment completed|Container security scan passed|Production smoke tests passed/);
  const docs=fs.readFileSync(path.join(archivedRoot,'README.md'),'utf8');
  assert.doesNotMatch(docs,/gh workflow run ci-production.yml -f environment=rollback|Automated deployment with rollback capabilities/);
  assert.match(docs,/No automatic or manual production rollback is implemented/);
});

test('archived production artifact receipt reports only validation and fails for missing or empty build', t => {
  const job=productionWorkflow().jobs['production-build-review'];
  assert.ok(job,'Expected fixed artifact-review job');
  const script=job.steps.find(step=>step.run).run;
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'production-build-review-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const summary=path.join(root,'summary.md');
  const run=()=>spawnSync('bash',['-c',script],{
    cwd:root,encoding:'utf8',env:{...process.env,GITHUB_STEP_SUMMARY:summary},timeout:5000
  });
  for(const makeDirectory of [false,true]){
    if(makeDirectory)fs.mkdirSync(path.join(root,'dist'));
    const result=run();
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/missing or empty/);
    assert.equal(fs.existsSync(summary),false);
  }
  const artifact=path.join(root,'dist','index.html');
  fs.writeFileSync(artifact,'<!doctype html><title>synthetic</title>');
  assert.equal(run().status,0);
  const report=fs.readFileSync(summary,'utf8');
  assert.match(report,/nonempty build artifact was received/);
  assert.match(report,/No production deployment, traffic switch, health check, monitoring, or rollback was performed/);
  assert.equal(fs.readFileSync(artifact,'utf8'),'<!doctype html><title>synthetic</title>');
});
