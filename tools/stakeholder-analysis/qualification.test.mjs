import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractAssistantOutput, runOne, validateOutput } from './run-dev-smoke.mjs';

const example = {
  id: 'DEV99',
  date: '2026-07-14',
  target: 'community pilot',
  excerpt: 'Zoë supports the community pilot.'
};

test('requires supported labels and anchors an exact UTF-8 quote to its source bytes', () => {
  const result = validateOutput(JSON.stringify({
    sentiment: 'positive', stance: 'support', quote: 'Zoë supports'
  }), example);
  assert.deepEqual([result.startByte, result.endByte], [0, Buffer.byteLength('Zoë supports')]);
  assert.throws(() => validateOutput('{"sentiment":"positive","stance":"support","quote":"Zoë supports","invented":"x"}', example),
    /Unexpected model output fields/);
  assert.throws(() => validateOutput('{"sentiment":"positive","stance":"unknown","quote":"Zoë"}', example),
    /Invalid stance label/);
  assert.throws(() => validateOutput('{"sentiment":"positive","stance":"support","quote":"Zoë agrees"}', example),
    /not an exact source substring/);
  assert.throws(() => validateOutput('not JSON', example), /not valid JSON/);
});

test('reports malformed output shape without exposing model text', () => {
  const output = 'synthetic-only-model-text';
  assert.throws(() => validateOutput(output, example), error => {
    assert.match(error.message, /shape=non-object-prefix/);
    assert.match(error.message, new RegExp(`bytes=${Buffer.byteLength(output)}`));
    assert(!error.message.includes(output));
    return true;
  });
});

test('extracts only assistant content from the pinned runtime transcript envelope', () => {
  const prompt = 'synthetic-only-prompt';
  const response = '{"sentiment":"positive","stance":"support","quote":"Zoë supports"}';
  assert.equal(extractAssistantOutput(`User:\n${prompt}\n\nAssistant:\n${response}\n\n`, prompt), response);
  assert.throws(() => extractAssistantOutput(`User:\nother prompt\n\nAssistant:\n${response}`, prompt),
    error => !error.message.includes(prompt));
  assert.throws(() => extractAssistantOutput(`User:\n${prompt}\n\nAssistant:\n[Start thinking]\nprivate text`, prompt),
    error => !error.message.includes('private text'));
});

test('fails closed when the private qualification prompt secret is missing', () => {
  const env = { ...process.env };
  delete env.STAKEHOLDER_QUALIFICATION_SYSTEM_PROMPT;
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL('./run-dev-smoke.mjs', import.meta.url)),
    '--runtime', '/missing/runtime',
    '--model', '/missing/model',
    '--output', '/tmp/unused-qualification-output.json'
  ], { encoding: 'utf8', env });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing required STAKEHOLDER_QUALIFICATION_SYSTEM_PROMPT secret/);
  assert.doesNotMatch(result.stderr, /\/missing\/runtime|\/missing\/model/);
});

test('requires uncertainty on the axes marked for mandatory abstention', () => {
  const ambiguous = { ...example, mustAbstain: ['sentiment', 'stance'] };
  assert.throws(() => validateOutput(JSON.stringify({
    sentiment: 'neutral', stance: 'none', quote: 'Zoë supports'
  }), ambiguous), /Required abstentions did not occur for DEV99: sentiment=neutral, stance=none/);
  assert.doesNotThrow(() => validateOutput(JSON.stringify({
    sentiment: 'uncertain', stance: 'uncertain', quote: 'Zoë supports'
  }), ambiguous));
});

test('rejects a failed local runtime without returning a success-shaped result', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-runtime-fail-'));
  const runtime = join(directory, 'fail');
  try {
    await writeFile(runtime, '#!/bin/sh\nexit 17\n', { mode: 0o700 });
    await assert.rejects(runOne({
      runtime, model: '/synthetic/model.gguf', example, systemPrompt: ''
    }), /Local inference exited/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('accepts a valid synthetic runtime response and records source-derived metadata', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-runtime-valid-'));
  const runtime = join(directory, 'emit');
  try {
    const source = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const schema = JSON.parse(readFileSync(args[args.indexOf('--json-schema-file') + 1], 'utf8'));
if (schema.type !== 'object' || !schema.required.includes('quote')) process.exit(19);
const prompt = readFileSync(args[args.indexOf('--file') + 1], 'utf8');
const target = args[args.indexOf('--output-file') + 1];
writeFileSync(target, 'User:\\n' + prompt + '\\n\\nAssistant:\\n' +
  JSON.stringify({sentiment:'positive',stance:'support',quote:'Zoë supports'}) + '\\n\\n');
`;
    await writeFile(runtime, source, { mode: 0o700 });
    const result = await runOne({ runtime, model: '/synthetic/model.gguf', example, systemPrompt: '' });
    assert.deepEqual([result.startByte, result.endByte], [0, Buffer.byteLength('Zoë supports')]);
    assert.equal(result.date, example.date);
    assert.equal(result.target, example.target);
    assert.equal(result.sentiment, 'positive');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('kills a timed-out inference process and reports failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-runtime-timeout-'));
  const runtime = join(directory, 'sleep');
  try {
    await writeFile(runtime, '#!/bin/sh\nsleep 2\n', { mode: 0o700 });
    await assert.rejects(runOne({
      runtime, model: '/synthetic/model.gguf', example, systemPrompt: '', timeoutMs: 50
    }),
      /Local inference exceeded timeout/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
