const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { createProviderConsent } = require('../src/provider-consent');

const details = {
  provider: 'openai',
  model: 'fixture-private-model',
  destination: 'https://provider.example.invalid/v1/fixture-private-path',
  userPrompt: 'fixture-private-requirements',
  apiKey: 'fixture-private-credential',
};
const denied = { code: 'LLM_CONSENT_REQUIRED' };

function streams(tty = true) {
  const input = new PassThrough();
  const output = new PassThrough();
  input.isTTY = tty;
  output.isTTY = tty;
  let printed = '';
  output.on('data', chunk => { printed += chunk.toString(); });
  return { input, output, printed: () => printed };
}

const tests = [];

tests.push(['Non-TTY provider consent requires exact invocation environment opt-in', async () => {
  for (const value of [undefined, '', 'false', 'yes', 'TRUE', '1']) {
    const env = value === undefined ? {} : { LLM_ALLOW_PROVIDER_DATA: value };
    const io = streams(false);
    const authorize = createProviderConsent({
      ...io, env,
      askForApproval: async () => assert.fail('noninteractive execution must not ask for input'),
    });
    await assert.rejects(authorize(details), denied);
  }
  const io = streams(false);
  const authorize = createProviderConsent({
    ...io, env: { LLM_ALLOW_PROVIDER_DATA: 'true' },
    askForApproval: async () => assert.fail('explicit opt-in must not read input'),
  });
  await authorize(details);
  assert.match(io.printed(), /provider\.example\.invalid/);
  assert.match(io.printed(), /requirements?|prompt data/i);
  assert.match(io.printed(), /LLM_ALLOW_PROVIDER_DATA=true/);
  assert.doesNotMatch(io.printed(), /fixture-private/);
}]);

tests.push(['Consent opt-in cannot be granted by later environment changes', async () => {
  const env = {};
  const authorize = createProviderConsent({ ...streams(false), env });
  env.LLM_ALLOW_PROVIDER_DATA = 'true';
  await assert.rejects(authorize(details), denied);
  await assert.rejects(authorize({ ...details, model: 'new-model' }), denied);
}]);

tests.push(['Interactive consent single-flight deduplicates identical destinations and serializes distinct decisions', async () => {
  const io = streams();
  const decisions = [];
  const authorize = createProviderConsent({
    ...io, env: {},
    askForApproval: ({ input, output, message }) => {
      assert.equal(input, io.input);
      assert.equal(output, io.output);
      assert.match(message, /\[y\/N\]/i);
      return new Promise(resolve => decisions.push(resolve));
    },
  });
  const first = authorize(details);
  const duplicate = authorize(details);
  const other = authorize({ ...details, destination: 'https://other.example.invalid/fixture' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(decisions.length, 1, 'the first decision is pending and duplicate callers share it');
  decisions[0](true);
  await Promise.all([first, duplicate]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(decisions.length, 2);
  decisions[1](false);
  await assert.rejects(other, denied);
  await authorize(details);
  await assert.rejects(authorize({ ...details, destination: 'https://other.example.invalid/fixture' }), denied);
  assert.equal(decisions.length, 2, 'each exact identity is cached, including rejection');
  assert.match(io.printed(), /provider\.example\.invalid/);
  assert.match(io.printed(), /other\.example\.invalid/);
  assert.doesNotMatch(io.printed(), /fixture-private/);
}]);

tests.push(['Changing model, endpoint path, or provider requires a distinct interactive approval', async () => {
  const io = streams();
  let approvals = 0;
  const authorize = createProviderConsent({
    ...io, env: {}, askForApproval: async () => { approvals++; return true; },
  });
  await authorize(details);
  await authorize({ ...details, model: 'another-model' });
  await authorize({ ...details, destination: 'https://provider.example.invalid/v1/other' });
  await authorize({ ...details, provider: 'anthropic' });
  await authorize(details);
  assert.equal(approvals, 4);
}]);

tests.push(['Approval callback cancellation, rejection, and non-boolean truthy result fail closed', async () => {
  for (const askForApproval of [async () => false, async () => undefined, async () => 'yes', async () => { throw new Error('fixture-private-credential'); }]) {
    const io = streams();
    const authorize = createProviderConsent({ ...io, env: {}, askForApproval });
    await assert.rejects(authorize(details), error => {
      assert.equal(error.code, denied.code);
      assert.doesNotMatch(error.message, /fixture-private/);
      return true;
    });
  }
}]);

async function actualQuestion(answer, approved) {
  const io = streams();
  const authorize = createProviderConsent({ ...io, env: {} });
  let timer;
  try {
    // Wait until the actual readline question is emitted, then supply the
    // synthetic terminal response (or end the input without a response).
    io.output.on('data', function respond() {
      if (!io.printed().includes('[y/N]')) return;
      io.output.removeListener('data', respond);
      setImmediate(() => answer === null ? io.input.end() : io.input.write(answer + '\n'));
    });
    const authorization = authorize(details);
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Interactive consent fixture did not finish')), 5000);
    });
    const result = Promise.race([authorization, deadline]);
    if (approved) await result;
    else await assert.rejects(result, denied);
    assert.match(io.printed(), /provider\.example\.invalid/);
    assert.doesNotMatch(io.printed(), /fixture-private/);
  } finally {
    clearTimeout(timer);
    io.input.destroy();
    io.output.destroy();
  }
}

tests.push(['Real readline consent requires yes; no, default Enter, and EOF deny', async () => {
  for (const [answer, approved] of [['yes', true], ['Y', true], ['no', false], ['', false], [null, false]]) {
    await actualQuestion(answer, approved);
  }
}]);

tests.push(['Consent output rejects unsafe query, userinfo and fragments without displaying them', async () => {
  const io = streams();
  const authorize = createProviderConsent({
    ...io, env: {}, askForApproval: async () => assert.fail('unsafe identity must not reach prompt'),
  });
  for (const destination of [
    'https://fixture-private-user@provider.example.invalid/v1/',
    'https://provider.example.invalid/v1/?token=fixture-private-credential',
    'https://provider.example.invalid/v1/#fixture-private-credential',
  ]) {
    await assert.rejects(authorize({ ...details, destination }), error => {
      assert.equal(error.code, denied.code);
      assert.doesNotMatch(error.message, /fixture-private/);
      return true;
    });
  }
  assert.equal(io.printed(), '');
}]);

module.exports = tests;
