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
