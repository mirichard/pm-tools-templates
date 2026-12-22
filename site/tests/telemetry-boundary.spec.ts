import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { allowTelemetryOrigin, createTelemetryStore } from '../telemetry.js';

test('bounded telemetry storage preserves ordinary preview counts and timestamp shape', () => {
  const store = createTelemetryStore(2);
  const valid = {event:'preview', path:'docs/valid.md', ts:'2026-12-21T12:00:00.000Z'};
  assert.equal(store.record(valid),200);
  assert.equal(store.record(valid),200);
  assert.equal(store.record({...valid,path:'docs/other.md'}),200);
  assert.equal(store.record({...valid,path:'docs/third.md'}),429);
  assert.equal(store.record(valid),200);
  assert.deepEqual(store.snapshot(),{
    events:{'preview:docs/valid.md':3,'preview:docs/other.md':1},
    last:{'preview:docs/valid.md':valid.ts,'preview:docs/other.md':valid.ts}
  });
});

test('telemetry rejects wrong types, unsupported paths and noncanonical timestamps before storage', () => {
  const store = createTelemetryStore();
  const valid = {event:'preview',path:'docs/valid.md'};
  for(const bad of [null, [], {...valid,event:'other'}, {...valid,path:'../outside.md'}, {...valid,path:'C:bad.md'},
    {...valid,path:'x'.repeat(513)+'.md'}, {...valid,path:{name:'x'}}, {...valid,ts:{}}, {...valid,ts:'infinity'}]) {
    assert.equal(store.record(bad),400);
  }
  assert.deepEqual(store.snapshot(),{events:{},last:{}});
});

test('telemetry origin guard rejects cross-origin and invalid browser requests', () => {
  const host='localhost:5173';
  assert.equal(allowTelemetryOrigin('http://localhost:5173',host,'http','same-origin'),true);
  assert.equal(allowTelemetryOrigin(undefined,host,'http',undefined),true);
  for(const origin of ['null','https://example.invalid','http://localhost:5174','http://localhost:5173/path']) {
    assert.equal(allowTelemetryOrigin(origin,host,'http','same-origin'),false);
  }
  for(const site of ['same-site','cross-site']) assert.equal(allowTelemetryOrigin(undefined,host,'http',site),false);
});

test('live API rejects invalid origins and payloads; normal preview is counted', async ({request}) => {
  const valid = {event:'preview',path:'docs/telemetry-boundary-test.md',ts:'2026-12-21T12:00:00.000Z'};
  const before = await (await request.get('/api/dashboard')).json();
  const bad = await request.post('/api/telemetry',{data:valid,headers:{Origin:'https://example.invalid'}});
  expect(bad.status()).toBe(403);
  expect((await request.post('/api/telemetry',{data:{...valid,event:'wrong'}})).status()).toBe(400);
  expect((await request.post('/api/telemetry',{data:{...valid,path:'x'.repeat(5000)}})).status()).toBe(413);
  const good=await request.post('/api/telemetry',{data:valid,headers:{Origin:'http://localhost:5173'}});
  expect(good.status()).toBe(200);
  const after=await (await request.get('/api/dashboard')).json();
  const key='preview:'+valid.path;
  expect(after.events[key]).toBe((before.events[key]||0)+1);
  expect(after.last[key]).toBe(valid.ts);
});
