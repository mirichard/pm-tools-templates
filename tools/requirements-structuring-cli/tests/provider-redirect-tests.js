const assert = require('node:assert/strict');
const http = require('node:http');
const LLMClient = require('../src/llm-client');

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

function clientAt(provider, url) {
  const client = Object.create(LLMClient.prototype);
  Object.assign(client, {
    provider, baseUrl: url, apiKey: 'test-only-fixture-key', model: 'fixture-model',
    maxTokens: 100, temperatureStructure: 0.2, timeout: 5000, saveTraces: false,
  });
  return client;
}

const messages = { systemPrompt: 'first line\nsecond line', userPrompt: 'fixture request' };

async function rejectsRedirect(provider) {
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
      res.writeHead(307, { location: redirectDestination.url + '/unexpected' });
      res.end();
    });
    const client = clientAt(provider, endpoint.url + '/completion');
    await assert.rejects(() => client.chat(messages), /API error \(307\)/);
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
        res.end(JSON.stringify({ content: [{ text: 'ok' }], choices: [{ message: { content: 'ok' } }] }));
      });
    });
    const client = clientAt(provider, endpoint.url + '/completion');
    assert.equal(await client.chat(messages), 'ok');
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
  ['Anthropic credentialed prompts reject redirects without contacting the destination', () => rejectsRedirect('anthropic')],
  ['OpenAI-compatible credentialed prompts reject redirects without contacting the destination', () => rejectsRedirect('openai')],
  ['Anthropic direct provider endpoint preserves credentials and legitimate text', () => directEndpointWorks('anthropic')],
  ['OpenAI-compatible direct loopback endpoint preserves credentials and legitimate text', () => directEndpointWorks('openai')],
];
