const assert = require('node:assert/strict');
const http = require('node:http');
const { LOOPBACK_HOST, allowLocalRequest, localRequestGuard } = require('../src/local-request-guard');

async function withServer(test) {
  let calls = 0;
  const server = http.createServer((req, res) => {
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => res.end(JSON.stringify(body));
    localRequestGuard(req, res, () => { calls++; res.end('accepted'); });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });
  try {
    const { address, port } = server.address();
    assert.equal(address, '127.0.0.1');
    const request = (headers = {}, method = 'GET') => new Promise((resolve, reject) => {
      const req = http.request({ hostname: LOOPBACK_HOST, port, path: '/api/test', method, headers }, res => {
        res.resume();
        res.once('end', () => resolve(res.statusCode));
      });
      req.once('error', reject);
      req.end();
    });
    await test({ port, request, calls: () => calls });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

module.exports = [
  ['Loopback API allows direct CLI and same-origin browser requests', async () => {
    await withServer(async ({ port, request, calls }) => {
      assert.equal(await request(), 200);
      assert.equal(await request({ Host: `localhost:${port}`, Origin: `http://localhost:${port}`, 'Sec-Fetch-Site': 'same-origin' }, 'POST'), 200);
      assert.equal(calls(), 2);
    });
  }],
  ['Loopback API blocks foreign origins and cross-site browser requests before route execution', async () => {
    await withServer(async ({ request, calls }) => {
      assert.equal(await request({ Origin: 'https://example.invalid' }, 'POST'), 403);
      assert.equal(await request({ Origin: 'null' }, 'POST'), 403);
      assert.equal(await request({ 'Sec-Fetch-Site': 'cross-site' }), 403);
      assert.equal(calls(), 0);
    });
  }],
  ['Loopback API rejects DNS-rebinding hostnames and nonmatching ports', async () => {
    await withServer(async ({ port, request, calls }) => {
      assert.equal(await request({ Host: `example.invalid:${port}` }), 403);
      assert.equal(await request({ Host: `localhost:${port === 65535 ? 65534 : port + 1}` }), 403);
      assert.equal(calls(), 0);
    });
  }],
  ['WebSocket admission shares the HTTP origin and host policy', async () => {
    const req = (headers) => ({ socket: { localPort: 3000 }, headers });
    assert.equal(allowLocalRequest(req({ host: 'localhost:3000', origin: 'http://localhost:3000' })), true);
    assert.equal(allowLocalRequest(req({ host: 'localhost:3000', origin: 'https://example.invalid' })), false);
    assert.equal(allowLocalRequest(req({ host: 'example.invalid:3000' })), false);
  }],
];

const { AIService } = require('../src/ai-service');
const axios = require('axios');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const validAssessment = {
  projectName: 'Synthetic project', industry: 'software_development', teamSize: 'medium',
  duration: 'short', complexity: 'moderate', changeFrequency: 'rarely',
  stakeholderTypes: ['technical'], experience: 'intermediate'
};

function isolatedAIService() {
  // No real analytics directory or provider is used in tests.
  class IsolatedService extends AIService { async loadHistoricalData() {} }
  const service = new IsolatedService();
  service.aiConfig.openai.enabled = false;
  return service;
}

async function withAIService(test) {
  const service = isolatedAIService();
  const server = await new Promise(resolve => {
    const listener = service.app.listen(0, LOOPBACK_HOST, () => resolve(listener));
  });
  try {
    const request = (route, body, headers = {}) => new Promise((resolve, reject) => {
      const req = http.request({
        hostname: LOOPBACK_HOST, port: server.address().port, path: '/api/ai/' + route,
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }
      }, res => {
        let result = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { result += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(result) }));
      });
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });
    await test(service, request);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

module.exports.push(
  ['AI service validates assessment before route work and keeps supported inputs', async () => {
    await withAIService(async (_service, request) => {
      for (const body of [
        { assessment: null }, { assessment: [] }, { assessment: { complexity: 'constructor' } },
        { assessment: { projectName: 'x'.repeat(513) } },
        { assessment: { stakeholderTypes: 'technical' } }, { assessment: { teamSize: '__proto__' } }
      ]) {
        const response = await request('risk-analysis', body);
        assert.equal(response.status, 400);
      }
      assert.equal((await request('risk-analysis', { assessment: { projectName: 'x'.repeat(40000) } })).status, 413);
      for (const route of ['risk-analysis', 'resource-optimization', 'schedule-forecast', 'success-factors', 'project-intelligence']) {
        assert.equal((await request(route, { assessment: validAssessment })).status, 200);
      }
      assert.equal((await request('resource-optimization', { assessment: {} })).status, 200);
      for (const headers of [
        { Origin: 'https://example.invalid' }, { Origin: 'null' },
        { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { Host: 'example.invalid' }
      ]) {
        assert.equal((await request('risk-analysis', { assessment: validAssessment }, headers)).status, 403);
      }
    });
  }],
  ['AI provider has bounded request/response and time limits, no redirects and capped concurrency', async () => {
    const service = isolatedAIService();
    service.aiConfig.openai.enabled = true;
    service.aiConfig.openai.apiKey = 'synthetic-not-a-credential';
    const originalPost = axios.post;
    const calls = [];
    const pending = [];
    axios.post = (url, body, options) => {
      calls.push({ url, body, options });
      return new Promise(resolve => pending.push(() => resolve({ data: { choices: [{ message: { content: 'synthetic' } }] } })));
    };
    let requests;
    try {
      requests = Array.from({ length: 3 }, () => service.getExternalAIInsights(validAssessment));
      assert.equal(calls.length, 2);
      assert.equal(calls[0].options.timeout, 30000);
      assert.equal(calls[0].options.maxRedirects, 0);
      assert.equal(calls[0].options.maxContentLength, 262144);
      assert.equal(calls[0].options.maxBodyLength, 32768);
      assert.equal(calls[0].options.signal.aborted, false);
      assert.match((await requests[2]).message, /temporarily unavailable/);
      pending.forEach(resolve => resolve());
      assert.equal((await requests[0]).insights, 'synthetic');
      assert.equal((await requests[1]).insights, 'synthetic');
      const resumed = service.getExternalAIInsights(validAssessment);
      assert.equal(calls.length, 3);
      pending[pending.length - 1]();
      assert.equal((await resumed).insights, 'synthetic');
    } finally {
      pending.forEach(resolve => resolve());
      if (requests) await Promise.all(requests);
      axios.post = originalPost;
    }
    assert.equal((await requests[0]).insights, 'synthetic');
  }],
  ['AI provider rate budget is enforced across completed requests and invalid content fails closed', async () => {
    const service = isolatedAIService();
    service.aiConfig.openai.enabled = true;
    service.aiConfig.openai.apiKey = 'synthetic-not-a-credential';
    const originalPost = axios.post;
    let requests = 0;
    axios.post = async () => {
      requests++;
      if (requests === 2) throw new Error('synthetic sensitive diagnostic');
      return { data: { choices: [{ message: { content: requests === 1 ? { unexpected: true } : 'synthetic' } }] } };
    };
    try {
      assert.match((await service.getExternalAIInsights(validAssessment)).message, /unavailable/);
      assert.equal((await service.getExternalAIInsights(validAssessment)).message, 'External AI analysis unavailable');
      for (let index = 0; index < 8; index++) {
        assert.equal((await service.getExternalAIInsights(validAssessment)).insights, 'synthetic');
      }
      assert.match((await service.getExternalAIInsights(validAssessment)).message, /temporarily unavailable/);
      assert.equal(requests, 10);
    } finally { axios.post = originalPost; }
  }],
  ['AI historical loader accepts valid analytics but refuses malformed, linked and oversized entries', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-history-'));
    const service = isolatedAIService();
    service.analyticsPath = path.join(dir, 'analytics');
    service.modelsPath = path.join(dir, 'models');
    try {
      await fs.mkdir(service.analyticsPath);
      const validRecord = JSON.stringify({ assessment: validAssessment });
      const outside = path.join(dir, 'outside.json');
      await fs.writeFile(outside, validRecord);
      await fs.writeFile(path.join(service.analyticsPath, 'valid.json'), validRecord);
      await fs.writeFile(path.join(service.analyticsPath, 'null.json'), 'null');
      await fs.writeFile(path.join(service.analyticsPath, 'invalid.json'), '{}');
      await fs.writeFile(path.join(service.analyticsPath, 'oversize.json'), validRecord + ' '.repeat(262145));
      await fs.symlink(outside, path.join(service.analyticsPath, 'linked.json'));
      await fs.link(outside, path.join(service.analyticsPath, 'hardlinked.json'));
      await AIService.prototype.loadHistoricalData.call(service);
      assert.equal(service.historicalData.length, 1);
      assert.equal(service.findSimilarProjects(validAssessment).length, 1);
      assert.equal(await fs.readFile(outside, 'utf8'), validRecord);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }]
);

module.exports.push(['AI history refuses to report a complete dataset when its record budget is exceeded', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-history-budget-'));
  const service = isolatedAIService();
  service.analyticsPath = path.join(dir, 'analytics');
  service.modelsPath = path.join(dir, 'models');
  try {
    await fs.mkdir(service.analyticsPath);
    const record = JSON.stringify({ assessment: validAssessment });
    for (let index = 0; index < 501; index++) {
      await fs.writeFile(path.join(service.analyticsPath, index + '.json'), record);
    }
    await AIService.prototype.loadHistoricalData.call(service);
    assert.equal(service.historicalData.length, 0);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}]);

module.exports.push(['AI endpoints reject legacy browser-simple submissions before assessment work', async () => {
  const service = isolatedAIService();
  const server = await new Promise(resolve => {
    const listener = service.app.listen(0, LOOPBACK_HOST, () => resolve(listener));
  });
  try {
    for (const route of ['risk-analysis', 'resource-optimization', 'schedule-forecast', 'success-factors', 'project-intelligence']) {
      for (const media of ['text/plain', 'application/x-www-form-urlencoded']) {
        const result = await new Promise((resolve, reject) => {
          const req = http.request({
            hostname: LOOPBACK_HOST, port: server.address().port, path: '/api/ai/' + route,
            method: 'POST', headers: { 'Content-Type': media }
          }, res => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          });
          req.on('error', reject);
          req.end(JSON.stringify({ assessment: validAssessment }));
        });
        assert.equal(result, 400);
      }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
}]);
