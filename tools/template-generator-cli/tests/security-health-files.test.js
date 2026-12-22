const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { sampleMarkdown, inspectAnalytics } = require('../src/health-file-checks');

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'health-files-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'repo');
  fs.mkdirSync(root);
  return { temp, root };
}

test('Markdown samples do not parse filenames as shell words or read linked outside files', t => {
  const { temp, root } = fixture(t);
  const outside = path.join(temp, 'outside.md');
  fs.writeFileSync(outside, 'http synthetic marker');
  const nested = path.join(root, 'split ', outside.slice(1));
  fs.mkdirSync(path.dirname(nested), { recursive: true });
  fs.writeFileSync(nested, 'no link');
  fs.symlinkSync(outside, path.join(root, 'linked.md'));
  fs.linkSync(outside, path.join(root, 'hard.md'));
  fs.writeFileSync(path.join(root, 'ordinary file.md'), 'https://example.com');
  assert.deepEqual(sampleMarkdown(root, 10), { templatesAccessed: 2, filesWithLinks: 1 });
});

test('Markdown sampling excludes oversized input and respects the sample limit', t => {
  const { root } = fixture(t);
  fs.writeFileSync(path.join(root, 'huge.md'), 'x'.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(path.join(root, 'normal.md'), 'http');
  assert.deepEqual(sampleMarkdown(root, 1), { templatesAccessed: 1, filesWithLinks: 1 });
});

test('analytics counts legitimate JSON and rejects linked or malformed inputs', t => {
  const { temp, root } = fixture(t);
  assert.deepEqual(inspectAnalytics(root), { status: 'no_data' });
  const analytics = path.join(root, 'analytics');
  fs.mkdirSync(analytics);
  const outside = path.join(temp, 'outside.json');
  fs.writeFileSync(outside, '{}');
  fs.writeFileSync(path.join(analytics, 'valid.json'), '{}');
  fs.writeFileSync(path.join(analytics, 'bad.json'), '{');
  fs.symlinkSync(outside, path.join(analytics, 'linked.json'));
  fs.linkSync(outside, path.join(analytics, 'hard.json'));
  assert.deepEqual(inspectAnalytics(root), { totalFiles: 4, validFiles: 1, corruptFiles: 3, integrity: 'degraded' });
});

test('analytics rejects a redirected data directory', t => {
  const { temp, root } = fixture(t);
  fs.mkdirSync(path.join(temp, 'outside'));
  fs.symlinkSync(path.join(temp, 'outside'), path.join(root, 'analytics'), 'dir');
  assert.throws(() => inspectAnalytics(root), /Unsafe analytics directory/);
});

// Instantiate only the persistence methods, without starting monitoring or HTTP.
const { HealthMonitor } = require('../src/health-monitor');
function monitorFixture(t) {
  const { temp, root } = fixture(t);
  const monitor = Object.create(HealthMonitor.prototype);
  monitor.persistenceRoot = root;
  monitor.healthDataPath = path.join(root, 'health-data');
  monitor.healthData = { overall: { status: 'healthy', score: 1 }, system: {}, services: {}, lastCheck: '2026-01-01T00:00:00Z' };
  return { temp, root, monitor };
}

test('health persistence saves and reloads ordinary state and trend files', async t => {
  const { root, monitor } = monitorFixture(t);
  fs.mkdirSync(path.join(root, 'health-data'));
  await monitor.saveHealthData();
  const stored = JSON.parse(fs.readFileSync(path.join(root, 'health-data', 'health-state.json')));
  assert.deepEqual(stored, monitor.healthData);
  const trend = fs.readdirSync(path.join(root, 'health-data')).filter(name => /^health-\d{4}-\d{2}-\d{2}\.json$/.test(name));
  assert.equal(trend.length, 1);
  monitor.healthData = { overall: { status: 'unknown' } };
  await monitor.loadHealthHistory();
  assert.deepEqual(monitor.healthData, stored);
});

test('health state refuses redirected directories for reads and writes', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(outside);
  const target = path.join(outside, 'health-state.json');
  const original = '{"overall":{"status":"synthetic outside"}}';
  fs.writeFileSync(target, original);
  fs.symlinkSync(outside, path.join(root, 'health-data'), 'dir');
  await monitor.loadHealthHistory();
  assert.equal(monitor.healthData.overall.status, 'healthy');
  await monitor.saveHealthData();
  assert.equal(fs.readFileSync(target, 'utf8'), original);
  assert.deepEqual(fs.readdirSync(outside), ['health-state.json']);
});

test('health state refuses symbolic and hard-linked file targets', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const outside = path.join(temp, 'outside.json');
  const original = '{"overall":{"status":"synthetic outside"}}';
  fs.writeFileSync(outside, original);
  fs.mkdirSync(path.join(root, 'health-data'));
  const target = path.join(root, 'health-data', 'health-state.json');
  for (const link of [fs.symlinkSync, fs.linkSync]) {
    link(outside, target);
    await monitor.loadHealthHistory();
    assert.equal(monitor.healthData.overall.status, 'healthy');
    await monitor.saveHealthData();
    assert.equal(fs.readFileSync(outside, 'utf8'), original);
    fs.unlinkSync(target);
  }
});

test('health history refuses oversized input without replacing current state', async t => {
  const { root, monitor } = monitorFixture(t);
  fs.mkdirSync(path.join(root, 'health-data'));
  fs.writeFileSync(path.join(root, 'health-data', 'health-state.json'), JSON.stringify({ overall: { status: 'invalid', note: 'x'.repeat(4 * 1024 * 1024) } }));
  await monitor.loadHealthHistory();
  assert.equal(monitor.healthData.overall.status, 'healthy');
});

test('analytics performance reads only a bounded sample and rejects unsafe sample inputs', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const analytics = path.join(root, 'analytics');
  fs.mkdirSync(analytics);
  const outside = path.join(temp, 'analytics-outside.json');
  fs.writeFileSync(outside, '{}');
  fs.symlinkSync(outside, path.join(analytics, '00-linked.json'));
  assert.equal((await monitor.measureAnalyticsPerformance()).status, 'error');
  fs.unlinkSync(path.join(analytics, '00-linked.json'));
  for (const name of ['01.json', '02.json', '03.json']) fs.writeFileSync(path.join(analytics, name), '{}');
  fs.writeFileSync(path.join(analytics, '99-invalid.json'), '{');
  assert.equal((await monitor.measureAnalyticsPerformance()).status, 'operational');
  assert.equal((await monitor.checkDataIntegrity()).corruptFiles, 1);
  assert.throws(() => inspectAnalytics(root, { limit: -1 }), /Invalid analytics sample limit/);
});

test('health trend and state writes never overwrite linked outside-file content', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const outside = path.join(temp, 'outside-write.json');
  const original = '{"synthetic":"leave unchanged"}';
  fs.writeFileSync(outside, original);
  const directory = path.join(root, 'health-data');
  fs.mkdirSync(directory);
  const state = path.join(directory, 'health-state.json');
  fs.linkSync(outside, state);
  await monitor.saveHealthData();
  assert.equal(fs.readFileSync(outside, 'utf8'), original);
  fs.unlinkSync(state);
  const trend = path.join(directory, `health-${new Date().toISOString().split('T')[0]}.json`);
  fs.symlinkSync(outside, trend);
  await monitor.saveHealthData();
  assert.equal(fs.readFileSync(outside, 'utf8'), original);
  assert.deepEqual(JSON.parse(fs.readFileSync(state, 'utf8')), monitor.healthData);
});

test('template integrity checks real subdirectories, including dotted names, not extensionless files', async t => {
  const { root, monitor } = monitorFixture(t);
  const dir = path.join(root, 'methodology-frameworks');
  fs.mkdirSync(path.join(dir, 'release.2'), {recursive:true});
  fs.mkdirSync(path.join(dir, 'ordinary'));
  fs.writeFileSync(path.join(dir, 'LICENSE'), 'not a directory');
  fs.writeFileSync(path.join(dir, 'ordinary', 'README.md'), '# Readme');
  fs.writeFileSync(path.join(dir, 'release.2', 'template.md'), '# Template');
  assert.deepEqual(await monitor.checkTemplateIntegrity(root),
    {totalTemplates:2, missingReadmes:1, integrity:'degraded'});
});
test('template integrity rejects linked top-level folders and does not count linked files', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'outside.md'), '# Outside');
  const dir = path.join(root, 'methodology-frameworks');
  fs.symlinkSync(outside, dir, 'dir');
  assert.match((await monitor.checkTemplateIntegrity(root)).error, /Unsafe template integrity directory/);
  fs.unlinkSync(dir);
  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(dir, 'ordinary'));
  fs.symlinkSync(path.join(outside, 'outside.md'), path.join(dir, 'ordinary', 'README.md'));
  assert.deepEqual(await monitor.checkTemplateIntegrity(root),
    {totalTemplates:0, missingReadmes:1, integrity:'degraded'});
});
test('template integrity reports an incomplete scan as an error at the entry budget', async t => {
  const { root, monitor } = monitorFixture(t);
  fs.mkdirSync(path.join(root, 'methodology-frameworks'));
  const original = fs.opendirSync;
  let inspected = 0;
  try {
    fs.opendirSync = () => ({
      readSync() { inspected++; return {name:'synthetic', isSymbolicLink:()=>false, isDirectory:()=>false, isFile:()=>true}; },
      closeSync() {}
    });
    assert.match((await monitor.checkTemplateIntegrity(root)).error, /entry limit/);
    assert.equal(inspected, 20001);
  } finally { fs.opendirSync = original; }
});

test('required file structure counts actual canonical directories, not files or links', async t => {
  const { temp, root, monitor } = monitorFixture(t);
  const required = ['methodology-frameworks', 'industry-specializations', 'role-based-toolkits', 'business-stakeholder-suite', 'tools'];
  for (const name of required) fs.mkdirSync(path.join(root, name));
  assert.deepEqual(await monitor.checkFileStructure(root), {
    requiredDirs: 5, missingDirs: [], structure: 'complete'
  });
  const outside = path.join(temp, 'outside-structure');
  fs.mkdirSync(outside);
  fs.rmdirSync(path.join(root, 'role-based-toolkits'));
  fs.symlinkSync(outside, path.join(root, 'role-based-toolkits'), 'dir');
  fs.rmdirSync(path.join(root, 'tools'));
  fs.writeFileSync(path.join(root, 'tools'), 'not a directory');
  assert.deepEqual(await monitor.checkFileStructure(root), {
    requiredDirs: 5, missingDirs: ['role-based-toolkits', 'tools'], structure: 'incomplete'
  });
  fs.rmdirSync(path.join(root, 'industry-specializations'));
  assert.deepEqual(await monitor.checkFileStructure(root), {
    requiredDirs: 5,
    missingDirs: ['industry-specializations', 'role-based-toolkits', 'tools'],
    structure: 'incomplete'
  });
});

const http = require('node:http');
const express = require('express');
const { LOOPBACK_HOST } = require('../src/local-request-guard');

async function withHealthAlertRoute(t, run) {
  const { monitor } = monitorFixture(t);
  monitor.healthData.alerts = [];
  monitor.app = express();
  monitor.setupRoutes();
  const server = http.createServer(monitor.app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });
  try {
    const request = (body, headers = {}, method = 'POST', route = '/api/health/alert') =>
      new Promise((resolve, reject) => {
        const req = http.request({
          hostname: LOOPBACK_HOST, port: server.address().port, path: route, method,
          headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }
        }, res => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { text += chunk; });
          res.on('end', () => {
            let data;
            try { data = JSON.parse(text); } catch { data = null; }
            resolve({ status: res.statusCode, data });
          });
        });
        req.once('error', reject);
        req.end(body === undefined ? undefined : JSON.stringify(body));
      });
    await run(monitor, request);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('bodyless health-check control requires non-simple request intent before work', async t => {
  await withHealthAlertRoute(t, async (monitor, request) => {
    const check = '/api/health/check';
    let calls = 0;
    monitor.performComprehensiveHealthCheck = async () => { calls++; };
    for (const headers of [{}, {'Content-Type':'text/plain'}, {'Content-Type':'application/x-www-form-urlencoded'}]) {
      assert.equal((await request(undefined, headers, 'POST', check)).status, 403);
    }
    assert.equal(calls, 0);
    assert.equal((await request({}, {}, 'POST', check)).status, 200);
    assert.equal((await request(undefined, {'X-PM-Tools-Request':'1'}, 'POST', check)).status, 200);
    assert.equal((await request(undefined, {'Content-Type':'application/json; charset=utf-8'}, 'POST', check)).status, 200);
    assert.equal((await request(undefined, {'X-PM-Tools-Request':'1',Origin:'https://example.invalid'}, 'POST', check)).status, 403);
    assert.equal((await request(undefined, {'X-PM-Tools-Request':'1','Sec-Fetch-Site':'same-site'}, 'POST', check)).status, 403);
    assert.equal(calls, 3);
  });
});

test('legacy browser-simple forms cannot create health alerts', async t => {
  await withHealthAlertRoute(t, async (monitor, request) => {
    const valid = { type: 'system', message: 'Synthetic alert', severity: 'warning' };
    for (const media of ['text/plain','application/x-www-form-urlencoded']) {
      assert.equal((await request(valid, {'Content-Type':media})).status, 400);
    }
    assert.equal(monitor.healthData.alerts.length, 0);
  });
});

test('health alert HTTP handler creates a plain serializable alert and responds', async t => {
  await withHealthAlertRoute(t, async (monitor, request) => {
    const response = await request({ type: 'system', message: 'Synthetic health alert', severity: 'warning',
      metadata: { sample: 1 } });
    assert.equal(response.status, 201);
    assert.equal(response.data.success, true);
    assert.equal(monitor.healthData.alerts.length, 1);
    const alert = monitor.healthData.alerts[0];
    assert.equal(alert.id, response.data.alertId);
    assert.equal(alert.type, 'system');
    assert.equal(alert.message, 'Synthetic health alert');
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(alert.metadata, { sample: 1 });
    assert.doesNotThrow(() => JSON.stringify(monitor.healthData));
    const listed = await request(undefined, {}, 'GET', '/api/health/alerts');
    assert.deepEqual(listed.data, [alert]);
    const dismissed = await request(undefined, {}, 'DELETE', '/api/health/alert/' + alert.id);
    assert.equal(dismissed.status, 200);
    assert.equal(monitor.healthData.alerts[0].status, 'dismissed');
  });
});

test('health alert HTTP handler rejects malformed, oversized and foreign-origin requests before mutation', async t => {
  await withHealthAlertRoute(t, async (monitor, request) => {
    const valid = { type: 'system', message: 'Synthetic alert', severity: 'critical' };
    for (const bad of [
      {}, [], { ...valid, type: [] }, { ...valid, message: '' }, { ...valid, message: 'line\\nnext'.replace('\\n', '\n') },
      { ...valid, severity: 'unsupported' }, { ...valid, message: 'x'.repeat(1025) },
      { ...valid, type: 'x'.repeat(65) }, { ...valid, metadata: [] },
      { ...valid, metadata: { sample: 'x'.repeat(5000) } }
    ]) {
      assert.equal((await request(bad)).status, 400);
      assert.equal(monitor.healthData.alerts.length, 0);
    }
    assert.equal((await request({ ...valid, message: 'x'.repeat(20000) })).status, 413);
    for (const headers of [
      {Origin:'https://example.invalid'}, {Origin:'null'},
      {'Sec-Fetch-Site':'cross-site'}, {'Sec-Fetch-Site':'same-site'}
    ]) {
      assert.equal((await request(valid, headers)).status, 403);
      assert.equal(monitor.healthData.alerts.length, 0);
    }
    const internal = await monitor.createAlert('service', 'Internal monitor alert', 'critical', { sample: 1 });
    assert.equal(internal.status, 'active');
    assert.equal(monitor.healthData.alerts.length, 1);
    assert.doesNotThrow(() => JSON.stringify(monitor.healthData));
  });
});

test('health alert HTTP records user text without copying it into operational logs', async t => {
  await withHealthAlertRoute(t, async (monitor, request) => {
    const logs = [];
    const original = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    try {
      const message = 'Synthetic caller-owned alert text';
      const response = await request({ type: 'system', message, severity: 'warning' });
      assert.equal(response.status, 201);
      assert.equal(monitor.healthData.alerts[0].message, message);
      assert.ok(logs.some(line => line.includes('HTTP health alert recorded')));
      assert.ok(logs.every(line => !line.includes(message)));
      await monitor.createAlert('system', 'Synthetic internal diagnostic', 'critical');
      assert.ok(logs.some(line => line.includes('Synthetic internal diagnostic')));
    } finally {
      console.log = original;
    }
  });
});

test('monitor samples CPU deltas, host memory and the storage volume', async t => {
  const { monitor, root } = monitorFixture(t);
  let tick = 0;
  t.mock.method(os, 'cpus', () => [
    { times: { user: tick, nice: 0, sys: 0, idle: 3 * tick++, irq: 0 } }
  ]);
  t.mock.method(os, 'totalmem', () => 100);
  t.mock.method(os, 'freemem', () => 60);
  t.mock.method(fs.promises, 'statfs', async () => ({ blocks: 200, bfree: 100 }));
  assert.equal(await monitor.getCPUUsage(), 0.25);
  assert.equal(await monitor.getMemoryUsage(), 0.4);
  assert.equal(await monitor.getDiskUsage(), 0.5);
  assert.equal(fs.promises.statfs.mock.calls[0].arguments[0], root);
});

test('missing or invalid telemetry remains unknown without a false critical alert', async t => {
  const { monitor } = monitorFixture(t);
  t.mock.method(os, 'cpus', () => []);
  t.mock.method(os, 'totalmem', () => 0);
  t.mock.method(fs.promises, 'statfs', async () => { throw new Error('unavailable'); });
  assert.equal(await monitor.getCPUUsage(), null);
  assert.equal(await monitor.getMemoryUsage(), null);
  assert.equal(await monitor.getDiskUsage(), null);
  monitor.config = { alertThresholds: { cpuUsage: 0.8, memoryUsage: 0.9, diskUsage: 0.85 } };
  const system = { cpu: 0, memory: 0, disk: 0, network: { status: 'connected' } };
  assert.equal(monitor.calculateSystemHealthScore(system), 1);
  for (const invalid of [null, NaN, Infinity, -1, 1.1]) {
    assert.equal(monitor.calculateSystemHealthScore({ ...system, cpu: invalid }), null);
  }
  monitor.healthData.system = { ...system, disk: null, score: null };
  monitor.healthData.overall = monitor.calculateOverallHealth();
  assert.deepEqual(monitor.healthData.overall, { score: null, status: 'unknown' });
  assert.equal(monitor.getHealthStatus(null), 'unknown');
  monitor.createAlert = () => assert.fail('unknown score must not trigger a threshold alert');
  await monitor.checkAlertConditions();
});

test('monitor reports host uptime and load only for supported, valid samples', async t => {
  const { monitor } = monitorFixture(t);
  const platform = t.mock.method(os, 'platform', () => 'linux');
  const uptime = t.mock.method(os, 'uptime', () => 4567);
  const load = t.mock.method(os, 'loadavg', () => [0, 2, 4.5]);
  assert.equal(monitor.getSystemUptime(), 4567);
  assert.deepEqual(await monitor.getLoadAverage(), { '1min': 0, '5min': 2, '15min': 4.5 });
  uptime.mock.mockImplementation(() => -1);
  assert.equal(monitor.getSystemUptime(), null);
  load.mock.mockImplementation(() => [0, NaN, 1]);
  assert.equal(await monitor.getLoadAverage(), null);
  platform.mock.mockImplementation(() => 'win32');
  load.mock.mockImplementation(() => [0, 0, 0]);
  assert.equal(await monitor.getLoadAverage(), null);
});

test('unavailable ping does not assert an outage or earn connectivity points', async t => {
  const { monitor, root } = monitorFixture(t);
  const saved = process.env.PATH;
  let network;
  try {
    process.env.PATH = root;
    network = await monitor.getNetworkStatus();
  } finally {
    if (saved === undefined) delete process.env.PATH;
    else process.env.PATH = saved;
  }
  assert.equal(network.status, 'unknown');
  monitor.config = { alertThresholds: { cpuUsage: 0.8, memoryUsage: 0.9, diskUsage: 0.85 } };
  assert.equal(monitor.calculateSystemHealthScore({ cpu: 0, memory: 0, disk: 0, network }), 0.75);
  assert.equal(monitor.getHealthStatus(0.8), 'healthy');
  assert.equal(monitor.getHealthStatus(0.6), 'warning');
  assert.equal(monitor.getHealthStatus(0.3), 'degraded');
  assert.equal(monitor.getHealthStatus(0.299), 'critical');
});
