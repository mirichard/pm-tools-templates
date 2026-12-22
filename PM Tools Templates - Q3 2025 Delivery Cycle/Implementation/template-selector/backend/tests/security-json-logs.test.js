const assert = require('node:assert/strict');
const request = require('supertest');
process.env.NODE_ENV = 'test';
const app = require('../server');

test('rating requests are JSON-only and legacy simple form writes cannot proceed', async () => {
  const route = '/api/templates/1/rate';
  for (const contentType of ['application/x-www-form-urlencoded', 'text/plain']) {
    const blocked = await request(app).post(route).set('Host', 'localhost:3001')
      .set('Content-Type', contentType).send('rating=5');
    assert.equal(blocked.status, 415);
  }
  const valid = await request(app).post(route).set('Host', 'localhost:3001')
    .set('Content-Type', 'application/json; charset=utf-8').send({ rating: 5, feedback: 'helpful' });
  assert.equal(valid.status, 200);
  assert.equal((await request(app).post('/api/templates/search').set('Host', 'localhost:3001')
    .send({ query: 'project' })).status, 200);
  assert.equal((await request(app).post('/api/templates/recommended').set('Host', 'localhost:3001')
    .send({})).status, 200);
});

test('invalid rating types and control sequences cannot create forged log entries', async () => {
  const captured = [];
  const original = console.log;
  console.log = (...args) => captured.push(args.join(' '));
  try {
    for (const rating of ['1\nFORGED', '4', true, {}, [], null, 0, 6]) {
      const result = await request(app).post('/api/templates/1/rate')
        .set('Host', 'localhost:3001').send({ rating });
      assert.equal(result.status, 400);
    }
    const valid = await request(app).post('/api/templates/one%0AFORGED/rate')
      .set('Host', 'localhost:3001').send({ rating: 4.5, feedback: 'positive\nFORGED' });
    assert.equal(valid.status, 200);
    assert.ok(captured.some(line => line === 'Rating submitted successfully'));
    assert.ok(!captured.some(line => line.includes('FORGED')));
  } finally {
    console.log = original;
  }
});
