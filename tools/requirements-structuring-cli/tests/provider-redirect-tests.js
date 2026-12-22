const assert = require('node:assert/strict');
const http = require('node:http');
const { withProviderEnv } = require('./provider-boundary-tests');

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

async function stopServer(server) {
  if (!server) return;
  await new Promise(resolve => server.close(resolve));
}

function withClientAt(provider, url, run) {
  return withProviderEnv({
    LLM_PROVIDER: provider, LLM_BASE_URL: url, LLM_API_KEY: 'test-only-fixture-key',
    LLM_MODEL: 'fixture-model', LLM_MAX_TOKENS: '100', LLM_TIMEOUT: '5000',
    LLM_ALLOW_PROVIDER_DATA: 'true',
  }, Client => run(new Client()));
}

const messages = { systemPrompt: 'first line\nsecond line', userPrompt: 'fixture request' };

async function rejectsRedirect(provider, status) {
  let reached = 0;
  let redirectDestination;
  let endpoint;
  try {
    redirectDestination = await startServer((req, res) => {
      reached++;
      req.resume();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ content: [{ text: 'unexpected' }], choices: [{ message: { content: 'unexpected' } }] }));
    });
    endpoint = await startServer((req, res) => {
      req.resume();
      res.writeHead(status, { location: redirectDestination.url + '/unexpected' });
      res.end();
    });
    await withClientAt(provider, endpoint.url + '/completion', async client => {
      await assert.rejects(() => client.chat(messages), error => error.message.includes('(' + status + ')'));
    });
    assert.equal(reached, 0, 'credentialed prompt request must not reach redirected endpoint');
  } finally {
    await Promise.all([stopServer(endpoint?.server), stopServer(redirectDestination?.server)]);
  }
}

async function directEndpointWorks(provider) {
  let request;
  let endpoint;
  try {
    endpoint = await startServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        request = { headers: req.headers, body: JSON.parse(body) };
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], choices: [{ message: { content: 'ok' } }] }));
      });
    });
    await withClientAt(provider, endpoint.url + '/completion', async client => {
      assert.equal(await client.chat(messages), 'ok');
    });
    assert.equal(request.body.messages.at(-1).content, messages.userPrompt);
    if (provider === 'anthropic') {
      assert.equal(request.headers['x-api-key'], 'test-only-fixture-key');
      assert.equal(request.body.system, messages.systemPrompt);
    } else {
      assert.equal(request.headers.authorization, 'Bearer test-only-fixture-key');
      assert.equal(request.body.messages[0].content, messages.systemPrompt);
    }
  } finally {
    await stopServer(endpoint?.server);
  }
}

module.exports = [
  ...['anthropic', 'openai'].flatMap(provider =>
    [301, 302, 303, 307, 308].map(status => [
      provider + ' credentialed prompts reject HTTP ' + status + ' without contacting the destination',
      () => rejectsRedirect(provider, status),
    ])),

  ['Anthropic direct provider endpoint preserves credentials and legitimate text', () => directEndpointWorks('anthropic')],
  ['OpenAI-compatible direct loopback endpoint preserves credentials and legitimate text', () => directEndpointWorks('openai')],
];
