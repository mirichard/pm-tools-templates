const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { once } = require('node:events');
const { DashboardServer } = require('../src/dashboard-server.js');

async function withDashboard(t, callback) {
  // Isolate the production middleware/routes and avoid data collection or cron
  // side effects. A subclass still constructs the real HTTP and WS servers.
  const staticRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-static-'));
  fs.writeFileSync(path.join(staticRoot, 'index.html'), '<!doctype html><title>Dashboard fixture</title>');
  class FixtureDashboard extends DashboardServer {
    setupMiddleware() { super.setupMiddleware(staticRoot); }
    setupDataCollection() {}
    startPeriodicUpdates() {}
  }
  const dashboard = new FixtureDashboard();
  await new Promise(resolve => dashboard.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const client of dashboard.wss.clients) client.terminate();
    await new Promise(resolve => dashboard.wss.close(resolve));
    await new Promise(resolve => dashboard.server.close(resolve));
    fs.rmSync(staticRoot, { recursive: true, force: true });
  });
  const port = dashboard.server.address().port;
  const request = (method, pathname, headers = {}, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
  await callback({ dashboard, request, port });
}

test('rate limit covers static assets, API and malformed JSON before any parsing', async t => {
  await withDashboard(t, async ({request}) => {
    const first = await request('GET', '/');
    assert.equal(first.status, 200);
    assert.match(first.body, /Dashboard fixture/);
    for (let i = 1; i < 100; i++) {
      assert.equal((await request('GET', '/api/dashboard/overview')).status, 200);
    }
    for (const route of ['/', '/index.html', '/api/dashboard/overview', '/api/dashboard/health']) {
      const blocked = await request('GET', route);
      assert.equal(blocked.status, 429);
      assert.match(String(blocked.headers['retry-after']), /^\d+$/);
    }
    const malformed = await request('POST', '/api/dashboard/alerts', {
      'Content-Type': 'application/json'
    }, '{invalid-json');
    assert.equal(malformed.status, 429);

    // After a full rolling window, the same client must be accepted again.
    const now = Date.now;
    Date.now = () => now() + 15 * 60 * 1000 + 1;
    try {
      assert.equal((await request('GET', '/api/dashboard/overview')).status, 200);
    } finally {
      Date.now = now;
    }
  });
});

test('cross-site requests are rejected and forwarded address changes cannot evade the local budget', async t => {
  await withDashboard(t, async ({request}) => {
    assert.equal((await request('GET', '/', {Origin:'https://outside.invalid'})).status, 403);
    for(let i=0; i<100; i++) {
      assert.equal((await request('GET','/api/dashboard/overview', { 'x-forwarded-for': '203.0.113.1' })).status,200);
    }
    assert.equal((await request('GET','/api/dashboard/overview', { 'x-forwarded-for': '203.0.113.2' })).status,429);
  });
});

test('invalid WebSocket diagnostics do not expose untrusted payloads and valid requests still work', async t => {
  await withDashboard(t, async ({ dashboard, port }) => {
    const observed = [];
    const previousLog=console.log, previousError=console.error;
    console.log = (...args) => observed.push(args.join(' '));
    console.error = (...args) => observed.push(args.join(' '));
    try {
      const socket = new WebSocket('ws://127.0.0.1:' + port);
      const opened = once(socket,'open');
      const initial = once(socket,'message');
      await opened;
      assert.equal(JSON.parse((await initial)[0]).type, 'dashboard-data');
      const response = once(socket,'message');
      socket.send(JSON.stringify({type:'synthetic-private-marker\nforged-entry'}));
      socket.send('synthetic-malformed-marker');
      socket.send(JSON.stringify({type:'request-update'}));
      assert.equal(JSON.parse((await response)[0]).type,'dashboard-data');
      assert.ok(!observed.some(line=>/synthetic-private-marker|synthetic-malformed-marker|forged-entry/.test(line)));
      assert.ok(observed.some(line=>line.includes('Unknown client message type')));
      assert.ok(observed.some(line=>line.includes('Invalid WebSocket message')));
      socket.close();
      await once(socket,'close');
      const accepted = once(dashboard.wss, 'connection');
      const oversized=new WebSocket('ws://127.0.0.1:' + port);
      const oversizedOpened = once(oversized,'open');
      const [peer] = await accepted;
      const peerClosed = new Promise(resolve => peer.once('close', resolve));
      await oversizedOpened;
      const closed=once(oversized,'close');
      oversized.send('x'.repeat(65*1024));
      assert.equal((await closed)[0],1009);
      await peerClosed;
      assert.equal(dashboard.wss.clients.size,0);
    } finally {
      console.log=previousLog;
      console.error=previousError;
    }
  });
});
