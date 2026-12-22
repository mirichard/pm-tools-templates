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
