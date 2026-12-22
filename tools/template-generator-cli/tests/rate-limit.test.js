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

function recordAlertBroadcasts(dashboard) {
  const messages = [];
  dashboard.clients.add({readyState:WebSocket.OPEN,send:message=>messages.push(JSON.parse(message))});
  return messages;
}

const alertRoute = '/api/dashboard/alerts';
const jsonHeaders = {'Content-Type':'application/json'};
const validAlert = {type:'project-risk',message:'Risk reviewed',severity:'warning',projectId:'project-17'};

test('dashboard alert route rejects missing bodies and unsupported shapes without broadcasting', async t => {
  await withDashboard(t, async ({dashboard,request}) => {
    const messages = recordAlertBroadcasts(dashboard);
    for(const [headers,body] of [
      [{},undefined], [{'Content-Type':'text/plain'},JSON.stringify(validAlert)],
      [{'Content-Type':'application/x-www-form-urlencoded'},'type=project-risk&message=Review&severity=warning'],
      [jsonHeaders,'null'], [jsonHeaders,'[]'], [jsonHeaders,'{}'],
      [jsonHeaders,JSON.stringify({type:'project-risk',severity:'warning'})]
    ]) {
      const response = await request('POST',alertRoute,headers,body);
      assert.equal(response.status,400);
      assert.deepEqual(JSON.parse(response.body),{error:'Invalid alert request'});
      assert.deepEqual(messages,[]);
    }
  });
});

test('dashboard alert route rejects nested, wrong-type, and oversized fields without broadcasting', async t => {
  await withDashboard(t,async ({dashboard,request}) => {
    const messages=recordAlertBroadcasts(dashboard);
    for(const patch of [
      {type:{nested:'not a type'}}, {message:['not a message']}, {severity:1},
      {projectId:{nested:['not an ID']}}, {projectId:true}, {message:''},
      {type:' '.repeat(4)}, {severity:'x'.repeat(129)}, {type:'x'.repeat(129)},
      {message:'x'.repeat(4097)}, {message:'é'.repeat(2049)},
      {projectId:'x'.repeat(257)}, {projectId:9007199254740992}
    ]) {
      const response=await request('POST',alertRoute,jsonHeaders,JSON.stringify({...validAlert,...patch}));
      assert.equal(response.status,400);
      assert.deepEqual(JSON.parse(response.body),{error:'Invalid alert request'});
      assert.deepEqual(messages,[]);
    }
  });
});

test('dashboard alert route returns generic errors for JSON parser failures and limits without logging request content', async t => {
  await withDashboard(t, async ({dashboard,request}) => {
    const messages=recordAlertBroadcasts(dashboard);
    const diagnostics=[];
    const originalError=console.error;
    console.error=(...args)=>diagnostics.push(args);
    try {
      const malformed=await request('POST',alertRoute,jsonHeaders,'{"message":"synthetic-marker",oops}');
      assert.equal(malformed.status,400);
      assert.deepEqual(JSON.parse(malformed.body),{error:'Invalid alert request'});
      const caseAndSlash=await request('POST','/api/dashboard/ALERTS/',jsonHeaders,'{invalid}');
      assert.equal(caseAndSlash.status,400);
      assert.deepEqual(JSON.parse(caseAndSlash.body),{error:'Invalid alert request'});
      const tooLarge=await request('POST',alertRoute,jsonHeaders,JSON.stringify({...validAlert,message:'x'.repeat(110*1024)}));
      assert.equal(tooLarge.status,413);
      assert.deepEqual(JSON.parse(tooLarge.body),{error:'Alert request body too large'});
      const charset=await request('POST',alertRoute,{'Content-Type':'application/json; charset=latin1'},JSON.stringify(validAlert));
      assert.equal(charset.status,415);
      assert.deepEqual(JSON.parse(charset.body),{error:'Unsupported alert request encoding'});
      await new Promise(resolve=>setImmediate(resolve));
      assert.deepEqual(messages,[]);
      assert.deepEqual(diagnostics,[]);
    } finally {
      console.error=originalError;
    }
  });
});

test('dashboard alert route preserves valid response and broadcast protocol, including optional project ID', async t => {
  await withDashboard(t, async ({dashboard,request,port}) => {
    const messages=recordAlertBroadcasts(dashboard);
    const cases=[
      {...validAlert,ignored:{nested:true}},
      {type:'performance',message:'Synthetic system alert',severity:'critical'},
      {...validAlert,projectId:17},
      {...validAlert,projectId:null},
      {...validAlert,message:'é'.repeat(2048)},
      {...validAlert,type:'x'.repeat(128),severity:'s'.repeat(128),projectId:'p'.repeat(256)}
    ];
    for(const input of cases) {
      const before=messages.length;
      const response=await request('POST',alertRoute,{...jsonHeaders,Origin:'http://127.0.0.1:'+port},JSON.stringify(input));
      assert.equal(response.status,200);
      const result=JSON.parse(response.body);
      assert.deepEqual(Object.keys(result).sort(),['alertId','success']);
      assert.equal(result.success,true);
      assert.match(result.alertId,/^alert-\d+$/);
      assert.equal(messages.length,before+1);
      const event=messages.at(-1);
      assert.equal(event.type,'alert');
      const {id,timestamp,status,...received}=event.data;
      assert.equal(id,result.alertId);
      assert.equal(status,'active');
      assert.ok(Number.isFinite(Date.parse(timestamp)));
      const {ignored,...expected}=input;
      assert.deepEqual(received,expected);
    }
    const before=messages.length;
    for (const headers of [
      {Origin:'https://outside.invalid'}, {Origin:'null'},
      {'Sec-Fetch-Site':'cross-site'}, {'Sec-Fetch-Site':'same-site'},
      {Host:'rebound.invalid:'+port}
    ]) {
      const denied=await request('POST',alertRoute,{...jsonHeaders,...headers},JSON.stringify(validAlert));
      assert.equal(denied.status,403);
      assert.equal(messages.length,before);
    }
  });
});
