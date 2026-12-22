const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
process.env.NODE_ENV = 'test';
const app = require('../server');

test('local direct and proxy API clients retain search, health and rating', async () => {
  const health = await request(app).get('/api/health').set('Host','localhost:3001');
  assert.equal(health.status,200);
  const search = await request(app).post('/api/templates/search')
    .set('Host','localhost:3001').set('Origin','http://localhost:3000').send({query:'project'});
  assert.equal(search.status,200);
  assert.equal(search.headers['access-control-allow-origin'],'http://localhost:3000');
  assert.ok(Array.isArray(search.body.templates));
  const rating = await request(app).post('/api/templates/1/rate')
    .set('Host','localhost').set('Origin','http://localhost').send({rating:4});
  assert.equal(rating.status,200);
});
test('cross-origin, invalid Host and oversized bodies are rejected at the HTTP boundary', async () => {
  for(const [host,origin] of [
    ['external.invalid','http://localhost:3000'],
    ['localhost:3001','https://external.invalid'],
    ['localhost:3001','null']
  ]){
    const denied=await request(app).post('/api/templates/1/rate').set('Host',host).set('Origin',origin).send({rating:4});
    assert.equal(denied.status,403);
    assert.equal(denied.headers['access-control-allow-origin'],undefined);
  }
  const excessive=await request(app).post('/api/templates/search')
    .set('Host','localhost:3001').set('Origin','http://localhost:3000').send({query:'x'.repeat(17000)});
  assert.equal(excessive.status,413);
});

test('state-changing same-site browser requests require an allowlisted Origin', async () => {
  const route = '/api/templates/1/rate';
  for (const site of ['same-site','cross-site','unexpected']) {
    const blocked = await request(app).post(route).set('Host','localhost:3001')
      .set('Sec-Fetch-Site',site).send({rating:4});
    assert.equal(blocked.status,403);
  }
  const allowed = await request(app).post(route).set('Host','localhost:3001')
    .set('Sec-Fetch-Site','same-site').set('Origin','http://localhost:3000').send({rating:4});
  assert.equal(allowed.status,200);
  const direct = await request(app).post(route).set('Host','localhost:3001').send({rating:4});
  assert.equal(direct.status,200);
  const safeRead = await request(app).get('/api/health').set('Host','localhost:3001').set('Sec-Fetch-Site','same-site');
  assert.equal(safeRead.status,200);
});
