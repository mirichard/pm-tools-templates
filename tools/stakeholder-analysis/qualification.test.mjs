import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evidenceSchema, evaluateExamples, extractAssistantOutput, parsePeakRss, runOne, validateExamples, validateOutput, writeEvaluation } from './run-dev-smoke.mjs';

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

test('limits generated quotes to bounded, verbatim source spans', () => {
  const excerpt = 'Zoë supports the pilot; no changes.';
  const choices = evidenceSchema(excerpt).properties.quote.enum;
  assert(choices.includes('Zoë supports'));
  assert(choices.includes('pilot; no changes.'));
  assert(!choices.includes('Zoe supports'));
  assert(!choices.includes('pilot no changes'));
  assert(choices.every(quote => excerpt.includes(quote) && Buffer.byteLength(quote) <= 160));
});

test('output validation enforces the same 12-word, 160-byte, whole-word quote bounds', () => {
  const words = Array.from({ length: 13 }, (_, i) => `w${i}`);
  const long = { ...example, excerpt: words.join(' ') };
  const pass = q => validateOutput(JSON.stringify({ sentiment: 'neutral', stance: 'none', quote: q }), long);
  assert.equal(pass(words.slice(0, 12).join(' ')).quote, words.slice(0, 12).join(' '));
  assert.throws(() => pass(words.join(' ')), /exceeds 12 words \(13\)/);

  const wide = { ...example, excerpt: `${'é'.repeat(70)} ${'ü'.repeat(11)} end` };
  const bytes = q => validateOutput(JSON.stringify({ sentiment: 'neutral', stance: 'none', quote: q }), wide);
  assert.equal(Buffer.byteLength(`${'é'.repeat(70)} ${'ü'.repeat(9)}`), 159);
  assert.throws(() => bytes(`${'é'.repeat(70)} ${'ü'.repeat(11)}`), /exceeds 160 UTF-8 bytes \(163\)/);
  assert.throws(() => bytes(`${'é'.repeat(70)} ${'ü'.repeat(5)}`), /whole-word/);

  const partial = q => validateOutput(JSON.stringify({ sentiment: 'neutral', stance: 'none', quote: q }), example);
  assert.throws(() => partial('oë supports'), /whole-word/);
  assert.throws(() => partial('Zoë supports '), /whole-word/);
});

test('anchors a repeated quote to the whole-word occurrence', () => {
  const repeated = { ...example, excerpt: 'whether the option' };
  const result = validateOutput(JSON.stringify({
    sentiment: 'neutral', stance: 'none', quote: 'the'
  }), repeated);
  assert.deepEqual([result.startByte, result.endByte], [8, 11]);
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
if (schema.type !== 'object' || !schema.properties.quote.enum.includes('Zoë supports')) process.exit(19);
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

test('passes JSON-escaped excerpts to the runtime literally so quotes keep the transcript boundary', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-runtime-escape-'));
  const runtime = join(directory, 'emit');
  const quoted = { ...example, excerpt: 'Ana said "ship it" and C:\\temp stays.' };
  try {
    // Mirrors llama.cpp: unless --no-escape is given, \" \\ \n etc. in the prompt are unescaped
    // before the model sees them and before the transcript echoes the prompt.
    const source = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
let prompt = readFileSync(args[args.indexOf('--file') + 1], 'utf8');
if (!args.includes('--no-escape')) prompt = prompt.replace(/\\\\(["'\\\\nrt])/g, (_, c) => ({ n: '\\n', r: '\\r', t: '\\t' })[c] ?? c);
writeFileSync(args[args.indexOf('--output-file') + 1], 'User:\\n' + prompt + '\\n\\nAssistant:\\n' +
  JSON.stringify({ sentiment: 'positive', stance: 'support', quote: 'said "ship it"' }) + '\\n');
`;
    await writeFile(runtime, source, { mode: 0o700 });
    const result = await runOne({ runtime, model: '/synthetic/model.gguf', example: quoted, systemPrompt: '' });
    assert.equal(result.quote, 'said "ship it"');
    assert.equal(Buffer.from(quoted.excerpt).subarray(result.startByte, result.endByte).toString(), 'said "ship it"');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('kills a timed-out inference process and reports failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-runtime-timeout-'));
  const runtime = join(directory, 'sleep');
  const descendantPidFile = join(directory, 'descendant.pid');
  let descendantPid;
  try {
    await writeFile(runtime, `#!/usr/bin/env node
const { spawn } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const descendant = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"], { stdio: 'ignore' });
writeFileSync(${JSON.stringify(descendantPidFile)}, String(descendant.pid));
`, { mode: 0o700 });
    await assert.rejects(runOne({
      runtime, model: '/synthetic/model.gguf', example, systemPrompt: '', timeoutMs: 100
    }),
      /Local inference exceeded timeout/);
    descendantPid = Number(await readFile(descendantPidFile, 'utf8'));
    const deadline = Date.now() + 2_000;
    let descendantStopped = false;
    while (Date.now() < deadline) {
      try {
        const status = await readFile(`/proc/${descendantPid}/status`, 'utf8');
        if (/^State:\s+Z/m.test(status)) {
          descendantStopped = true;
          break;
        }
      } catch (error) {
        if (error.code === 'ENOENT') {
          descendantStopped = true;
          break;
        }
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert(descendantStopped, 'Timed-out inference descendant is still running.');
  } finally {
    if (descendantPid) {
      try {
        process.kill(descendantPid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejects invalid batches and never passes held-out labels to inference', () => {
  assert.throws(() => validateExamples([example, example]), /Duplicate example ID/);
  assert.throws(() => validateExamples([{ ...example, date: '2026-02-30' }]), /Invalid observation date/);
  assert.throws(() => validateExamples([{ ...example, sentiment: 'positive' }]), /Unexpected excerpt field/);
  assert.throws(() => validateExamples([{ ...example, id: 'S01', mustAbstain: ['stance'] }]), /development examples only/);
  assert.throws(() => validateExamples([{ ...example, id: 'X01', mustAbstain: ['stance'] }]), /development examples only/);
  validateExamples([{ ...example, id: 'X01' }, { ...example, id: 'S64' }]);
  assert.throws(() => validateExamples([{ ...example, id: 'Y01' }]));
});

test('a failed batch leaves no result; retry records exact evidence without overwriting a previous run', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-evaluation-'));
  const runtime = join(directory, 'emit');
  const output = join(directory, 'evaluation.json');
  const options = { runtime, model: '/synthetic/model.gguf' };
  try {
    await writeFile(runtime, '#!/bin/sh\nexit 17\n', { mode: 0o700 });
    await assert.rejects(evaluateExamples([example], options), /1 synthetic example.*Local inference exited/);
    await assert.rejects(readFile(output), { code: 'ENOENT' });
    await writeFile(runtime, `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
const args = process.argv;
await setTimeout(350);
const prompt = readFileSync(args[args.indexOf('--file') + 1], 'utf8');
writeFileSync(args[args.indexOf('--output-file') + 1], 'User:\\n' + prompt + '\\n\\nAssistant:\\n' +
  JSON.stringify({sentiment:'positive',stance:'support',quote:'Zoë supports'}));
`);
    const result = await evaluateExamples([example], options);
    await writeEvaluation(output, result);
    assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), result);
    assert.equal(result.summary.exactSourceQuotes, 1);
    assert(result.summary.peakChildRssBytes > 0);
    await assert.rejects(writeEvaluation(output, { results: [] }), { code: 'EEXIST' });
    assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), result);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('RSS sampling treats a released memory map as a zero sample, not an error', () => {
  assert.equal(parsePeakRss('Name:\tllama-cli\nState:\tR (running)\nPid:\t9\n'), 0);
  assert.equal(parsePeakRss('Name:\tllama-cli\nState:\tZ (zombie)\n'), 0);
  assert.equal(parsePeakRss('Name:\tllama-cli\nState:\tS (sleeping)\nVmHWM:\t  2048 kB\n'), 2048 * 1024);
  assert.throws(() => parsePeakRss('not a status file'), /Unexpected \/proc status format/);
});
