const assert = require('node:assert/strict');
const axios = require('axios');
const dns = require('node:dns');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
let LLMClient;

const fixtureCredential = 'fixture-credential';
const genericCredential = 'fixture-custom-credential';
const prompts = {
  systemPrompt: 'Fixture policy\nSecond line',
  userPrompt: 'Fixture requirements\nSecond line',
};
const providerEnv = [
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_BASE_URL', 'LLM_API_KEY', 'LLM_ALLOW_PROVIDER_DATA',
  'GEMINI_API_KEY', 'GEMINI_MODEL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL',
  'OPENAI_API_KEY', 'OPENAI_MODEL', 'SAVE_LLM_TRACES', 'LLM_TRACE_DIR',
  'LLM_MAX_TOKENS', 'LLM_TIMEOUT', 'LLM_TEMPERATURE_STRUCTURE', 'LLM_TEMPERATURE_CREATIVE',
];

async function withProviderEnv(values, run) {
  const saved = Object.fromEntries(providerEnv.map(name => [name, process.env[name]]));
  const isolated = ['llm-client.js', 'provider-consent.js', 'structurer.js', 'ucs-transformer.js']
    .map(name => path.join(__dirname, '..', 'src', name));
  const cache = Object.fromEntries(isolated.map(name => [name, require.cache[name]]));
  const previousClient = LLMClient;
  const inputTTY = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  const outputTTY = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
  try {
    for (const name of providerEnv) delete process.env[name];
    Object.assign(process.env, values);
    for (const name of isolated) delete require.cache[name];
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true });
    LLMClient = require('../src/llm-client');
    return await run(LLMClient);
  } finally {
    LLMClient = previousClient;
    for (const name of isolated) {
      if (cache[name]) require.cache[name] = cache[name];
      else delete require.cache[name];
    }
    if (inputTTY) Object.defineProperty(process.stdin, 'isTTY', inputTTY);
    else delete process.stdin.isTTY;
    if (outputTTY) Object.defineProperty(process.stdout, 'isTTY', outputTTY);
    else delete process.stdout.isTTY;
    for (const name of providerEnv) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
}

function response(provider, value = 'ok') {
  if (provider === 'gemini') return { candidates: [{ content: { parts: [{ text: value }] } }] };
  if (provider === 'anthropic') return { content: [{ type: 'text', text: value }] };
  return { choices: [{ message: { content: value } }] };
}

// Every remote-address test replaces the actual transport before a client is
// constructed. No network or real credentials are used.
async function withTransport(responder, run) {
  const original = axios.post;
  const calls = [];
  // Also fence off the legacy SDK's fetch path when running the tests red on
  // the historical implementation; it must never perform real network I/O.
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('Unexpected network transport in provider fixture'); };
    axios.post = async (url, data, config) => {
      calls.push({ url, data, config });
      return { data: await responder(calls.at(-1), calls.length) };
    };
    return await run(calls);
  } finally {
    axios.post = original;
    globalThis.fetch = originalFetch;
  }
}

function assertSafeTransport(call) {
  assert.equal(call.config.maxRedirects, 0, 'credentialed requests may not follow redirects');
  assert.equal(call.config.proxy, false, 'provider transmission must use the explicitly approved endpoint, not an ambient proxy');
  assert.equal(call.config.adapter, 'http', 'explicit native adapter enforces redirect policy');
  assert.equal(call.config.httpsAgent.options.rejectUnauthorized, true, 'TLS validation cannot be disabled by ambient settings');
}

const approved = { LLM_ALLOW_PROVIDER_DATA: 'true' };
const customUrl = 'https://provider.example.invalid/v1/chat/completions';
const localUrl = 'http://127.0.0.1:49199/v1/chat/completions';
const official = [
  ['gemini', 'GEMINI_API_KEY', 'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent'],
  ['anthropic', 'ANTHROPIC_API_KEY', 'https://api.anthropic.com/v1/messages'],
  ['openai', 'OPENAI_API_KEY', 'https://api.openai.com/v1/chat/completions'],
];

const tests = [];

tests.push(['Provider-specific key cannot be sent to a custom destination', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const provider of ['openai', 'anthropic']) {
      const key = provider === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY';
      await withProviderEnv({
        ...approved, LLM_PROVIDER: provider, [key]: fixtureCredential, LLM_BASE_URL: customUrl,
      }, async () => {
        await assert.rejects(async () => new LLMClient().chat(prompts));
      });
    }
    assert.equal(calls.length, 0, 'reject before provider transport');
  });
}]);

tests.push(['Official credentials cannot follow lookalike, alternate port, or userinfo origins', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const endpoint of [
      'https://api.openai.com.provider.example.invalid/v1/chat/completions',
      'https://api.openai.com:8443/v1/chat/completions',
      'https://api.openai.com@provider.example.invalid/v1/chat/completions',
      'http://api.openai.com/v1/chat/completions',
      'https://api.anthropic.com/v1/messages',
    ]) {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential, LLM_BASE_URL: endpoint,
      }, async () => assert.rejects(async () => new LLMClient().chat(prompts)));
    }
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Generic key without an explicit destination and unknown provider fail closed', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const values of [
      { LLM_API_KEY: genericCredential },
      { LLM_API_KEY: genericCredential, GEMINI_API_KEY: fixtureCredential },
      { LLM_PROVIDER: 'unrecognized', LLM_API_KEY: genericCredential, LLM_BASE_URL: localUrl },
      { LLM_PROVIDER: '__proto__', OPENAI_API_KEY: fixtureCredential },
    ]) {
      await withProviderEnv({ ...approved, ...values }, async () => {
        await assert.rejects(async () => new LLMClient().chat(prompts));
      });
    }
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Noninteractive sends require exact explicit approval before provider transport', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const consent of [undefined, 'false', '1', 'yes', 'TRUE']) {
      const values = { LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: localUrl };
      if (consent !== undefined) values.LLM_ALLOW_PROVIDER_DATA = consent;
      await withProviderEnv(values, async () => {
        await assert.rejects(async () => new LLMClient().chat(prompts), undefined, 'noninteractive transmission requires approval');
      });
    }
    assert.equal(calls.length, 0, 'no request or prompt before consent');
    await withProviderEnv({ ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: localUrl }, async () => {
      assert.equal(await new LLMClient().chat(prompts), 'ok');
    });
    assert.equal(calls.length, 1);
  });
}]);

tests.push(['Official provider credentials are bound to their exact HTTPS destinations', async () => {
  for (const [provider, keyEnv, endpoint] of official) {
    await withTransport(() => response(provider), async calls => {
      await withProviderEnv({ ...approved, LLM_PROVIDER: provider, LLM_MODEL: 'fixture-model', [keyEnv]: fixtureCredential }, async () => {
        assert.equal(await new LLMClient().chat(prompts), 'ok');
      });
      assert.equal(calls.length, 1);
      const [call] = calls;
      assert.equal(call.url, endpoint);
      assertSafeTransport(call);
      const headers = new Map(Object.entries(call.config.headers).map(([key, value]) => [key.toLowerCase(), value]));
      if (provider === 'openai') {
        assert.equal(headers.get('authorization'), 'Bearer ' + fixtureCredential);
        assert.equal(call.data.messages[0].content, prompts.systemPrompt);
        assert.equal(call.data.messages[1].content, prompts.userPrompt);
      } else if (provider === 'anthropic') {
        assert.equal(headers.get('x-api-key'), fixtureCredential);
        assert.equal(call.data.system, prompts.systemPrompt);
        assert.equal(call.data.messages[0].content, prompts.userPrompt);
      } else {
        assert.equal(headers.get('x-goog-api-key'), fixtureCredential);
        assert.doesNotMatch(call.url, new RegExp(fixtureCredential));
        assert.equal(call.data.systemInstruction.parts[0].text, prompts.systemPrompt);
        assert.equal(call.data.contents[0].parts[0].text, prompts.userPrompt);
      }
    });
  }
}]);

tests.push(['Explicit generic custom destination accepts only its deliberate credential', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const url of [customUrl, localUrl, 'http://localhost:49199/v1/chat/completions', 'http://[::1]:49199/v1/chat/completions']) {
      for (const explicitProvider of [false, true]) {
        await withProviderEnv({
          ...approved, LLM_API_KEY: genericCredential, LLM_BASE_URL: url, OPENAI_API_KEY: fixtureCredential,
          ...(explicitProvider ? { LLM_PROVIDER: 'openai' } : {}),
        }, async () => assert.equal(await new LLMClient().chat(prompts), 'ok'));
        const call = calls.at(-1);
        assert.equal(call.url, url);
        assertSafeTransport(call);
        const headers = new Map(Object.entries(call.config.headers).map(([key, value]) => [key.toLowerCase(), value]));
        assert.equal(headers.get('authorization'), 'Bearer ' + genericCredential);
        assert.ok(!JSON.stringify(call).includes('Bearer ' + fixtureCredential));
      }
    }
    assert.equal(calls.length, 8);
    const azureUrl = 'https://fixture.openai.azure.com/openai/deployments/fixture/chat/completions?api-version=2024-10-01-preview';
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: azureUrl,
    }, async () => assert.equal(await new LLMClient().chat(prompts), 'ok'));
    assert.equal(calls.at(-1).url, azureUrl);
    assertSafeTransport(calls.at(-1));
  });
}]);

tests.push(['Custom provider credential matching an official credential is refused before send', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const keyName of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY']) {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', LLM_BASE_URL: customUrl, [keyName]: fixtureCredential, LLM_API_KEY: fixtureCredential,
      }, async () => assert.rejects(async () => new LLMClient().chat(prompts)));
    }
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'openai', LLM_BASE_URL: 'https://api.openai.com/v1/chat/completions',
      ANTHROPIC_API_KEY: fixtureCredential, LLM_API_KEY: fixtureCredential,
    }, async () => assert.rejects(async () => new LLMClient().chat(prompts)));
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Unsafe destination forms cannot reach transport', async () => {
  await withTransport(() => response('openai'), async calls => {
    const invalid = [
      'http://provider.example.invalid/v1/chat/completions',
      'http://192.0.2.1/v1/chat/completions',
      'http://127.0.0.2/v1/chat/completions',
      'http://127.1/v1/chat/completions',
      'http://2130706433/v1/chat/completions',
      'http://localhost.example.invalid/v1/chat/completions',
      'file:///tmp/fixture',
      'https://fixture-user@provider.example.invalid/v1/chat/completions',
      'https://provider.example.invalid/v1/chat/completions?token=fixture',
      'https://fixture.openai.azure.com/openai/deployments/fixture/chat/completions?api-version=2024-10-01&token=fixture',
      'https://fixture.openai.azure.com/openai/deployments/fixture/chat/completions?api-version=fixture',
      'https://fixture.openai.azure.com.evil.example.invalid/openai/deployments/fixture/chat/completions?api-version=2024-10-01',
      'https://provider.example.invalid/v1/chat/completions#fragment',
      'https://provider.example.invalid\\@fixture.invalid/v1/chat/completions',
      ' https://provider.example.invalid/v1/chat/completions',
      'https://provider.example.invalid/v1/\nchat/completions',
    ];
    for (const value of invalid) {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', LLM_BASE_URL: value, LLM_API_KEY: genericCredential,
      }, async () => assert.rejects(async () => new LLMClient().chat(prompts), undefined, 'reject an unsafe destination form'));
    }
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'gemini', LLM_BASE_URL: customUrl, GEMINI_API_KEY: fixtureCredential,
    }, async () => assert.rejects(async () => new LLMClient().chat(prompts)));
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Provider failures do not expose arbitrary server/error text, prompts or credentials', async () => {
  for (const [provider, keyEnv] of official) {
    for (const serverResponse of [false, true]) {
      const privateMarker = 'fixture-private-provider-error';
      const escaped = '\u001b[31m' + privateMarker;
      await withTransport(() => {
        const error = new Error(escaped + ' ' + fixtureCredential + ' ' + prompts.userPrompt);
        if (serverResponse) error.response = { status: 401, data: { error: { message: error.message } } };
        throw error;
      }, async calls => {
        await withProviderEnv({ ...approved, LLM_PROVIDER: provider, [keyEnv]: fixtureCredential, LLM_MODEL: 'fixture-model' }, async () => {
          await assert.rejects(async () => new LLMClient().chat(prompts), error => {
            assert.ok(!error.message.includes(privateMarker));
            assert.ok(!error.message.includes(fixtureCredential));
            assert.ok(!error.message.includes(prompts.userPrompt));
            assert.ok(!error.message.includes('\u001b'));
            if (serverResponse) assert.match(error.message, /401/);
            return true;
          });
        });
        assert.equal(calls.length, 1);
      });
    }
  }
}]);

tests.push(['Malformed provider response envelopes never become application text', async () => {
  for (const [provider, keyEnv] of official) {
    for (const malformed of [{}, response(provider, { role: 'system', content: 'fixture instruction' }), response(provider, null)]) {
      await withTransport(() => malformed, async calls => {
        await withProviderEnv({ ...approved, LLM_PROVIDER: provider, [keyEnv]: fixtureCredential, LLM_MODEL: 'fixture-model' }, async () => {
          await assert.rejects(async () => new LLMClient().chat(prompts));
        });
        assert.equal(calls.length, 1);
      });
    }
  }
}]);

tests.push(['Malformed or prohibited JSON from provider is not used as a structured result', async () => {
  for (const raw of ['{bad', '{"__proto__":{"polluted":true}}', 'null', '[]', '{fixture-private-provider-output']) {
    await withTransport(() => response('openai', raw), async calls => {
      await withProviderEnv({ ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential }, async () => {
        await assert.rejects(async () => new LLMClient().chatJSON(prompts), error => {
          assert.ok(!error.message.includes('fixture-private-provider-output'));
          return true;
        });
      });
      assert.equal(calls.length, 1);
    });
  }
}]);

tests.push(['Gemini model path injection and terminal control characters fail before send', async () => {
  await withTransport(() => response('gemini'), async calls => {
    for (const model of ['../fixture', 'models/../fixture', 'fixture?key=fixture', 'fixture#fragment', 'fixture/other', 'fixture\nmodel']) {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'gemini', GEMINI_API_KEY: fixtureCredential, LLM_MODEL: model,
      }, async () => assert.rejects(async () => new LLMClient().chat(prompts)));
    }
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Only formal data continues through the real correction and UCS chain', async () => {
  const data = {
    useCaseId: 'UC-TEST', useCaseName: 'Fixture',
    steps: [{ stepId: '1', actor: 'System', action: 'validates', businessObject: 'Request', sourceRequirementId: 'FR1' }],
    // These values are untrusted response data, not a provider routing configuration.
    provider: 'anthropic', baseUrl: 'https://untrusted.example.invalid/other', model: 'untrusted-model',
  };
  data.steps[0].instructions = 'private-unknown-field';
  data.steps[0].description = 'Fence ``` and a newline\ninside a data value';
  data.steps[0].sourceText = 'model-invented-source';
  const ucs = {
    useCaseId: 'UC-TEST', intent: 'Fixture', role: 'User', preconditions: [], postconditions: [],
    basicFlow: { steps: data.steps }, alternativeFlows: [], exceptionFlows: [],
  };
  await withTransport((call, count) => response('openai', JSON.stringify(count === 3 ? ucs : data)), async calls => {
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: localUrl, LLM_MODEL: 'fixture-model',
    }, async () => {
      const Parser = require('../src/parser');
      const Structurer = require('../src/structurer');
      const Transformer = require('../src/ucs-transformer');
      const parsed = new Parser().parseContent('## Basic Flow\nFR1: Validate a request');
      const structured = await new Structurer().structure(parsed);
      const result = await new Transformer().transform(structured);
      assert.equal(result.useCaseId, 'UC-TEST');
      assert.equal(result.sourceRequirements[0].id, 'FR1');
    });
    assert.equal(calls.length, 3, 'all three intended staged requests were made');
    for (const call of calls) {
      assert.equal(call.url, localUrl);
      assert.equal(call.data.model, 'fixture-model');
      assertSafeTransport(call);
    }
    for (const call of calls.slice(1)) {
      const prompt = call.data.messages[1].content;
      assert.ok(!prompt.includes(data.baseUrl));
      assert.doesNotMatch(prompt, /untrusted-model|private-unknown-field|model-invented-source/);
      assert.equal(prompt.split('```').length, 3, 'only the wrapper may delimit a JSON block');
      const payload = JSON.parse(prompt.split('```json\n')[1].split('\n```')[0]);
      assert.equal(payload.steps[0].description, data.steps[0].description);
      assert.equal(payload.steps[0].sourceText, 'FR1: Validate a request');
      assert.equal(payload.steps[0].sourceRequirementId, 'FR1');
    }
  });
}]);

tests.push(['Invalid formal fields cannot enter a subsequent request or override source IDs', async () => {
  const { formalPromptData } = require('../src/source-traceability');
  const step = { stepId: '1', actor: 'A', action: 'checks', businessObject: 'B', sourceRequirementId: 'FR1' };
  const data = { useCaseId: 'UC1', useCaseName: 'Fixture', steps: [step] };
  const map = new Map([['FR1', 'Source']]);
  assert.throws(() => formalPromptData({ ...data, steps: [{ ...step, actor: { role: 'system' } }] }, map), /malformed formal/);
  assert.throws(() => formalPromptData({ ...data, businessObjects: [{}] }, map), /malformed formal/);
  assert.throws(() => formalPromptData(data, new Map([['FR2', 'Other']])), /source ID/);
  assert.equal(JSON.parse(formalPromptData(data, undefined)).steps[0].sourceRequirementId, undefined);
}]);

tests.push(['Package .env cannot authorize transmission; explicit process opt-in works without leaking provider errors', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-consent-fixture-'));
  const packageRoot = path.join(__dirname, '..');
  try {
    for (const name of ['src', 'prompts', 'data', 'schemas']) {
      fs.cpSync(path.join(packageRoot, name), path.join(fixture, name), { recursive: true });
    }
    fs.copyFileSync(path.join(packageRoot, 'package.json'), path.join(fixture, 'package.json'));
    fs.symlinkSync(fs.realpathSync(path.join(packageRoot, 'node_modules')), path.join(fixture, 'node_modules'), 'junction');
    const marker = path.join(fixture, 'transport-marker');
    const envFile = path.join(fixture, '.env');
    fs.writeFileSync(envFile, [
      'LLM_PROVIDER=openai',
      'LLM_BASE_URL=' + localUrl,
      'LLM_API_KEY=' + genericCredential,
      'LLM_ALLOW_PROVIDER_DATA=true',
    ].join('\n') + '\n');
    const input = path.join(fixture, 'requirements.md');
    fs.writeFileSync(input, '## Basic Flow\nFR1: Fixture requirement\n');
    const mock = path.join(fixture, 'offline-transport.cjs');
    fs.writeFileSync(mock, [
      "const fs = require('node:fs');",
      "const axios = require('axios');",
      "globalThis.fetch = async () => { throw new Error('Unexpected transport'); };",
      "axios.post = async () => {",
      "  fs.writeFileSync(" + JSON.stringify(marker) + ", 'called');",
      "  const err = new Error('fixture-private-provider-error ' + process.env.LLM_API_KEY);",
      "  err.response = { status: 401, data: { error: { message: err.message } } };",
      "  throw err;",
      "};",
    ].join('\n'));
    const env = { ...process.env };
    for (const name of providerEnv) delete env[name];
    delete env.NODE_OPTIONS;
    const args = ['--require', mock, path.join(fixture, 'src', 'index.js'), 'detect', input];
    const invoke = values => spawnSync(process.execPath, args, {
      cwd: fixture, env: values, encoding: 'utf8', input: '', timeout: 15000,
    });
    const denied = invoke(env);
    assert.ifError(denied.error);
    assert.equal(denied.status, 1);
    assert.ok(!fs.existsSync(marker), '.env alone must not authorize transport');
    assert.match(denied.stdout + denied.stderr, /consent|approval|authoriz|LLM_ALLOW_PROVIDER_DATA/i);
    const allowed = invoke({ ...env, LLM_ALLOW_PROVIDER_DATA: 'true' });
    assert.ifError(allowed.error);
    assert.equal(allowed.status, 1, 'mock transport intentionally returns a provider error');
    assert.ok(fs.existsSync(marker), 'explicit environment opt-in reached the offline transport');
    const printed = allowed.stdout + allowed.stderr;
    assert.match(printed, /401/);
    assert.ok(!printed.includes(genericCredential));
    assert.ok(!printed.includes('fixture-private-provider-error'));
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}]);

tests.push(['Short private credentials are blocked in displayed origins, URL paths and model names', async () => {
  const key = 'a1b2c3';
  await withTransport(() => response('openai'), async calls => {
    for (const values of [
      { LLM_BASE_URL: 'https://' + key + '.example.invalid/v1' },
      { LLM_BASE_URL: 'https://' + key.toUpperCase() + '.example.invalid/v1' },
      { LLM_BASE_URL: customUrl + '/%61' + key.slice(1) },
      { LLM_BASE_URL: customUrl + '/' + key + '/../v1' },
      { LLM_BASE_URL: localUrl + '/' + key },
      { LLM_BASE_URL: localUrl, LLM_MODEL: 'model-' + key },
    ]) {
      await withProviderEnv({ ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: key, ...values }, async () => {
        await assert.rejects(new LLMClient().chat(prompts), error => {
          assert.equal(error.code, 'LLM_PROVIDER_POLICY');
          assert.ok(!error.message.includes(key));
          return true;
        });
      });
    }
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Configuration mutations cannot redirect a constructed client or substitute credentials', async () => {
  await withTransport(() => response('openai'), async calls => {
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential, LLM_MODEL: 'fixture-model',
    }, async () => {
      const client = new LLMClient();
      Object.assign(client, {
        provider: 'anthropic', model: 'other-model', baseUrl: customUrl, apiKey: genericCredential,
      });
      Object.assign(process.env, {
        LLM_PROVIDER: 'anthropic', LLM_BASE_URL: customUrl, OPENAI_API_KEY: genericCredential,
      });
      assert.equal(await client.chat(prompts), 'ok');
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].data.model, 'fixture-model');
    assert.equal(calls[0].config.headers.Authorization, 'Bearer ' + fixtureCredential);
  });
}]);

tests.push(['Ambiguous provider credentials and known credentials embedded in destination or model are rejected', async () => {
  await withTransport(() => response('openai'), async calls => {
    for (const values of [
      { OPENAI_API_KEY: fixtureCredential, ANTHROPIC_API_KEY: genericCredential },
      { LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: customUrl + '/' + genericCredential },
      { LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: customUrl + '/%66' + genericCredential.slice(1) },
      { LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential, LLM_MODEL: fixtureCredential },
    ]) {
      await withProviderEnv({ ...approved, ...values }, async () => {
        await assert.rejects(async () => new LLMClient().chat(prompts), error => {
          assert.equal(error.code, 'LLM_PROVIDER_POLICY');
          assert.ok(!error.message.includes(fixtureCredential));
          assert.ok(!error.message.includes(genericCredential));
          return true;
        });
      });
    }
    assert.equal(calls.length, 0);
  });
}]);

tests.push(['Localhost lookup cannot resolve to non-loopback or mixed addresses', async () => {
  const oldLookup = dns.lookup;
  try {
    await withTransport(async call => {
      assert.equal(typeof call.config.lookup, 'function');
      const result = () => new Promise((resolve, reject) => {
        call.config.lookup('localhost', { all: true }, (error, addresses) => error ? reject(error) : resolve(addresses));
      });
      for (const addresses of [
        [{ address: '192.0.2.1', family: 4 }],
        [{ address: '127.0.0.1', family: 4 }, { address: '192.0.2.1', family: 4 }],
        [],
      ]) {
        dns.lookup = (_host, _options, callback) => callback(null, addresses);
        await assert.rejects(result);
      }
      const local = [{ address: '127.0.0.1', family: 4 }, { address: '::1', family: 6 }];
      dns.lookup = (_host, _options, callback) => callback(null, local);
      assert.deepEqual(await result(), local);
      return response('openai');
    }, async calls => {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential,
        LLM_BASE_URL: 'http://localhost:49199/v1/chat/completions',
      }, async () => assert.equal(await new LLMClient().chat(prompts), 'ok'));
      assert.equal(calls.length, 1);
    });
  } finally {
    dns.lookup = oldLookup;
  }
}]);

tests.push(['Gemini multipart public response is preserved, thought text and blocked output are excluded', async () => {
  const publicText = 'firstsecond';
  await withTransport(() => ({
    candidates: [{
      finishReason: 'STOP',
      content: { parts: [{ text: 'fixture-private-thought', thought: true }, { text: 'first' }, { text: 'second' }] },
    }],
  }), async calls => {
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'gemini', GEMINI_API_KEY: fixtureCredential, LLM_MODEL: 'models/fixture-model',
    }, async () => assert.equal(await new LLMClient().chat(prompts), publicText));
    assert.equal(calls[0].url, official[0][2]);
  });
  for (const finishReason of ['SAFETY', 'RECITATION', 'LANGUAGE']) {
    await withTransport(() => ({
      candidates: [{ finishReason, content: { parts: [{ text: 'fixture-private-rejected-output' }] } }],
    }), async calls => {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'gemini', GEMINI_API_KEY: fixtureCredential, LLM_MODEL: 'fixture-model',
      }, async () => {
        await assert.rejects(async () => new LLMClient().chat(prompts), error => {
          assert.ok(!error.message.includes('fixture-private-rejected-output'));
          return true;
        });
      });
      assert.equal(calls.length, 1);
    });
  }
}]);

tests.push(['Approved opt-in traces preserve legitimate prompts without duplicating configured credentials or response', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-trace-fixture-'));
  try {
    await withTransport(() => response('openai', 'fixture-private-provider-output'), async calls => {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential,
        LLM_API_KEY: genericCredential, SAVE_LLM_TRACES: 'true', LLM_TRACE_DIR: temp,
      }, async () => {
        const text = await new LLMClient().chat({
          systemPrompt: 'fixture system context ' + fixtureCredential,
          userPrompt: 'fixture requirement ' + genericCredential,
        });
        assert.equal(text, 'fixture-private-provider-output');
      });
      assert.equal(calls.length, 1);
      const sent = calls[0].data.messages;
      assert.equal(sent[0].content, 'fixture system context [REDACTED]');
      assert.equal(sent[1].content, 'fixture requirement [REDACTED]');
      const files = fs.readdirSync(temp);
      assert.equal(files.length, 1);
      const trace = fs.readFileSync(path.join(temp, files[0]), 'utf8');
      const doc = JSON.parse(trace);
      assert.match(doc.messages[0].content, /fixture system context/);
      assert.match(doc.messages[1].content, /fixture requirement/);
      assert.equal(doc.response, '[REDACTED_REMOTE_RESPONSE]');
      assert.ok(!trace.includes(fixtureCredential));
      assert.ok(!trace.includes(genericCredential));
      assert.ok(!trace.includes('fixture-private-provider-output'));
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}]);

tests.push(['Feedback cannot present provider or authorization failures as a successful empty analysis', async () => {
  const FeedbackLoop = require('../src/feedback-loop');
  for (const code of ['LLM_CONSENT_REQUIRED', 'LLM_PROVIDER_POLICY', 'LLM_PROVIDER_REQUEST']) {
    const loop = new FeedbackLoop();
    loop.llm = {
      loadPrompt: async () => 'fixture prompt',
      chatJSON: async () => { throw Object.assign(new Error('fixture failure'), { code }); },
    };
    for (const method of ['_identifyGaps', '_suggestTestCases', '_discoverImplicit', '_refineFromFeedback']) {
      await assert.rejects(loop[method]({ useCaseId: 'UC-FIXTURE' }, []), { code });
    }
  }
}]);

tests.push(['Provider success cannot propagate configured credential echoes in text or parsed JSON', async () => {
  const rawCases = [
    'provider echoed ' + fixtureCredential,
    JSON.stringify({ content: { echo: fixtureCredential } }),
  ];
  const escaped = '\\u0066' + fixtureCredential.slice(1);
  const jsonCases = [
    JSON.stringify({ content: { echo: fixtureCredential } }),
    '{"content":{"echo":"' + escaped + '"}}',
    '{"content":{"' + escaped + '":"fixture"}}',
    JSON.stringify({ content: [{ echo: genericCredential }] }),
  ];
  await withProviderEnv({
    ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential, LLM_API_KEY: genericCredential,
  }, async () => {
    for (const raw of rawCases) {
      await withTransport(() => response('openai', raw), async calls => {
        await assert.rejects(async () => new LLMClient().chat(prompts), error => {
          assert.ok(!error.message.includes(fixtureCredential));
          assert.ok(!error.message.includes(genericCredential));
          return true;
        });
        assert.equal(calls.length, 1);
      });
    }
    for (const raw of jsonCases) {
      await withTransport(() => response('openai', raw), async calls => {
        await assert.rejects(async () => new LLMClient().chatJSON(prompts), error => {
          assert.ok(!error.message.includes(fixtureCredential));
          assert.ok(!error.message.includes(genericCredential));
          return true;
        });
        assert.equal(calls.length, 1, 'must not retry or send echoed credential downstream');
      });
    }
  });
}]);

tests.push(['Local credential echo checks exempt only the documented public Ollama placeholder', async () => {
  for (const key of ['abc123', 'ollama']) {
    await withProviderEnv({
      ...approved, LLM_PROVIDER: 'openai', LLM_BASE_URL: localUrl, LLM_API_KEY: key,
    }, async () => withTransport(() => response('openai', 'Response mentions ' + key), async () => {
      const result = new LLMClient().chat(prompts);
      if (key === 'ollama') assert.equal(await result, 'Response mentions ollama');
      else await assert.rejects(result, { code: 'LLM_PROVIDER_REQUEST' });
    }));
  }
}]);

tests.push(['IPv6 transition addresses cannot bypass approved destination policy', async () => {
  await withTransport(() => response('openai'), async calls => {
    // Both literal forms and canonical hexadecimal transition forms must fail
    // before authentication, regardless of scheme or operator opt-in.
    for (const host of [
      '[::]', '[::a00:1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[::ffff:0:a00:1]',
      '[64:ff9b::a00:1]', '[64:ff9b:1::a00:1]', '[2002:a00:1::]',
      '[2001:0:4136:e378:8000:63bf:3fff:fdd2]',
      '[2001:db8::5efe:a00:1]', '[2001:db8::200:5efe:a00:1]',
    ]) {
      for (const scheme of ['http', 'https']) {
        await withProviderEnv({
          ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential,
          LLM_BASE_URL: scheme + '://' + host + '/v1/chat/completions',
        }, async () => assert.rejects(async () => new LLMClient().chat(prompts), { code: 'LLM_PROVIDER_POLICY' }));
      }
    }
    assert.equal(calls.length, 0, 'transition literals must be rejected before any provider transport');
    // A native exact loopback address, or a native private HTTPS endpoint
    // that the operator deliberately configures, is not a disguised host.
    for (const endpoint of [
      'http://[::1]:49199/v1/chat/completions',
      'https://[::1]:49199/v1/chat/completions',
      'https://10.0.0.10/v1/chat/completions',
      'https://[fd00::a]/v1/chat/completions',
    ]) {
      await withProviderEnv({
        ...approved, LLM_PROVIDER: 'openai', LLM_API_KEY: genericCredential, LLM_BASE_URL: endpoint,
      }, async () => assert.equal(await new LLMClient().chat(prompts), 'ok'));
      assert.equal(calls.at(-1).url, endpoint);
      assertSafeTransport(calls.at(-1));
    }
    assert.equal(calls.length, 4);
  });
}]);

tests.push(['Provider DNS resolution rejects transition records and preserves approved native HTTPS endpoints', async () => {
  const oldLookup = dns.lookup;
  const publicRecords = [{ address: '192.0.2.10', family: 4 }, { address: '2001:db8::10', family: 6 }];
  const privateRecords = [{ address: '10.0.0.10', family: 4 }, { address: 'fd00::10', family: 6 }];
  const transitions = [
    '::', '::a00:1', '::ffff:7f00:1', '::ffff:0:a00:1',
    '64:ff9b::a00:1', '64:ff9b:1::a00:1', '2002:a00:1::',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::5efe:a00:1',
  ];
  try {
    for (const [provider, values] of [
      ['openai', { LLM_API_KEY: genericCredential, LLM_BASE_URL: customUrl }],
      ['openai', { OPENAI_API_KEY: fixtureCredential }],
      ['anthropic', { ANTHROPIC_API_KEY: fixtureCredential }],
      ['gemini', { GEMINI_API_KEY: fixtureCredential }],
    ]) {
      await withTransport(async ({ url, config }) => {
        assert.equal(typeof config.lookup, 'function', 'every provider has a DNS address boundary');
        const hostname = new URL(url).hostname;
        function resolve(records, options) {
          dns.lookup = (actualHostname, lookupOptions, callback) => {
            assert.equal(actualHostname, hostname);
            if (lookupOptions.all) callback(null, records);
            else callback(null, records[0]?.address, records[0]?.family);
          };
          return new Promise((resolve, reject) => {
            config.lookup(hostname, options, (error, addresses, family) =>
              error ? reject(error) : resolve({ addresses, family }));
          });
        }
        for (const address of transitions) {
          const mixed = [...publicRecords, { address, family: 6 }];
          await assert.rejects(resolve(mixed, { all: true }));
          // A single-address caller must not bypass checks of mixed records.
          await assert.rejects(resolve(mixed, { all: false }));
        }
        assert.deepEqual((await resolve(publicRecords, { all: true })).addresses, publicRecords);
        const single = await resolve(publicRecords, { all: false });
        assert.equal(single.addresses, publicRecords[0].address);
        assert.equal(single.family, publicRecords[0].family);
        if (url === customUrl) {
          // A native HTTPS internal endpoint can be deliberately configured.
          assert.deepEqual((await resolve(privateRecords, { all: true })).addresses, privateRecords);
        }
        return response(provider);
      }, async calls => {
        await withProviderEnv({ ...approved, LLM_PROVIDER: provider, LLM_MODEL: 'fixture-model', ...values },
          async () => assert.equal(await new LLMClient().chat(prompts), 'ok'));
        assert.equal(calls.length, 1);
      });
    }
  } finally {
    dns.lookup = oldLookup;
  }
}]);

tests.push(['Decoded model JSON rejects unsafe text and non-finite numbers before downstream use', async () => {
  const privateMarker = 'fixture-private-model-result';
  // Escapes are JSON syntax, not a mitigation: validation must apply after
  // parsing to both property names and text values (including nested arrays).
  const unsafe = [
    '\u0000', '\u0001', '\u000b', '\u001b', '\u007f',
    '\u0085', '\u009f', '\u202a', '\u202e', '\u2066', '\u2069',
    '\ud800', '\udc00',
  ];
  const invalid = [];
  for (const char of unsafe) {
    invalid.push({ raw: JSON.stringify({ content: privateMarker + char }), root: 'object' });
    invalid.push({ raw: JSON.stringify({ content: { [privateMarker + char]: 'fixture' } }), root: 'object' });
    invalid.push({ raw: JSON.stringify([{ content: [privateMarker + char] }]), root: 'array' });
  }
  invalid.push(
    { raw: '42', root: 'any' },
    { raw: 'null', root: 'any' },
    { raw: '{"content":{"amount":1e400,"marker":"' + privateMarker + '"}}', root: 'object' },
    { raw: '{"content":{"amount":-1e400,"marker":"' + privateMarker + '"}}', root: 'object' },
    { raw: '[{"amount":1e400,"marker":"' + privateMarker + '"}]', root: 'array' },
  );
  await withProviderEnv({
    ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential,
  }, async () => {
    for (const { raw, root } of invalid) {
      await withTransport(() => response('openai', raw), async calls => {
        await assert.rejects(async () => new LLMClient().chatJSON({ ...prompts, expectedRoot: root }), error => {
          assert.equal(error.code, 'LLM_PROVIDER_REQUEST');
          assert.ok(!error.message.includes(privateMarker), 'must not expose remote text in diagnostics');
          assert.doesNotMatch(error.message, /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u);
          return true;
        });
        assert.equal(calls.length, 1, 'unsafe model data must not trigger a retry or continuation');
      });
    }
  });
}]);

tests.push(['Decoded model JSON preserves international Unicode and legitimate multiline and tabular values', async () => {
  const legitimate = {
    content: {
      '名前': 'café — مرحبا — 你好 😀',
      text: 'first line\nsecond line\tcolumn\r\nthird line',
      words: ['mañana', 'עברית', 'e\u0301', '👩‍💻'],
      length: 42,
      small: 1e-250,
    },
  };
  await withProviderEnv({
    ...approved, LLM_PROVIDER: 'openai', OPENAI_API_KEY: fixtureCredential,
  }, async () => {
    for (const expected of [legitimate, [legitimate, { text: '第二 😀' }]]) {
      await withTransport(() => response('openai', JSON.stringify(expected)), async calls => {
        const actual = await new LLMClient().chatJSON({
          ...prompts, expectedRoot: Array.isArray(expected) ? 'array' : 'object',
        });
        assert.deepEqual(actual, expected);
        assert.equal(calls.length, 1);
      });
    }
  });
}]);

tests.push(['Formal projection requires own schema fields, rejects malformed values and preserves parser-owned provenance', () => {
  const { formalPromptData, sourceMap } = require('../src/source-traceability');
  const step = { stepId: '1', actor: 'A', action: 'checks', businessObject: 'B', sourceRequirementId: 'FR1' };
  const data = { useCaseId: 'UC1', useCaseName: 'Fixture', steps: [step] };
  const map = sourceMap([{ id: 'FR1', originalText: 'Fixture original source' }]);

  for (const field of ['useCaseId', 'useCaseName', 'steps']) {
    const own = { ...data };
    delete own[field];
    assert.throws(() => formalPromptData(Object.assign(Object.create({ [field]: data[field] }), own), map));
  }
  for (const field of ['stepId', 'actor', 'action', 'businessObject', 'sourceRequirementId']) {
    const own = { ...step };
    delete own[field];
    const inheritedStep = Object.assign(Object.create({ [field]: step[field] }), own);
    assert.throws(() => formalPromptData({ ...data, steps: [inheritedStep] }, map));
  }
  for (const businessObjects of [null, '', {}, false, 0, [{}]]) {
    assert.throws(() => formalPromptData({ ...data, businessObjects }, map));
  }
  for (const sourceRequirementId of [null, '', 'FR2', 2, [], {}]) {
    assert.throws(() => formalPromptData({ ...data, steps: [{ ...step, sourceRequirementId }] }, map));
  }
  assert.throws(() => sourceMap([Object.create({ id: 'FR1', originalText: 'Inherited' })]));
  assert.throws(() => formalPromptData(data, new Map()));
  assert.throws(() => formalPromptData(data, new Map([['FR1', { invalid: 'source' }]])));
  for (const malformed of [[{ id: ' FR1', originalText: 'Source' }], [{ id: 'FR1', originalText: '' }]]) {
    assert.throws(() => sourceMap(malformed));
  }

  // Inherited optional fields are not data. Unknown own response metadata
  // is stripped, not allowed to become outbound prompt content.
  const inheritedOptional = Object.assign(Object.create({ businessObjects: ['not own'] }), {
    ...data,
    provider: 'untrusted routing metadata',
    steps: [Object.assign(Object.create({ description: 'not own' }), {
      ...step, precondition: null, destination: 'untrusted route',
      sourceText: 'model-invented provenance',
    })],
  });
  const projected = JSON.parse(formalPromptData(inheritedOptional, map));
  assert.equal(projected.businessObjects, undefined);
  assert.equal(projected.provider, undefined);
  assert.equal(projected.steps[0].description, undefined);
  assert.equal(projected.steps[0].destination, undefined);
  assert.equal(projected.steps[0].precondition, null);
  assert.equal(projected.steps[0].sourceText, 'Fixture original source');
  assert.deepEqual(projected.sourceRequirements, [{ id: 'FR1', originalText: 'Fixture original source' }]);

  const legacy = JSON.parse(formalPromptData({
    ...data, sourceRequirements: [{ id: 'FR1', originalText: 'untrusted model catalog' }],
    steps: [{ ...step, sourceText: 'untrusted provenance' }],
    businessObjects: [],
  }, undefined));
  assert.equal(legacy.sourceRequirements, undefined);
  assert.equal(legacy.steps[0].sourceRequirementId, undefined);
  assert.equal(legacy.steps[0].sourceText, undefined);
  assert.deepEqual(legacy.businessObjects, []);
}]);

module.exports = tests;
module.exports.withProviderEnv = withProviderEnv;
module.exports.withTransport = withTransport;
