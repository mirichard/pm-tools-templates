#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { link, readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const examplesPath = join(root, 'tools/stakeholder-analysis/development-excerpts.json');
const labels = {
  sentiment: ['positive', 'neutral', 'negative', 'mixed', 'uncertain'],
  stance: ['support', 'oppose', 'conditional', 'none', 'uncertain']
};
export const quoteLimits = { maxWords: 12, maxBytes: 160 };
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['sentiment', 'stance', 'quote'],
  properties: {
    sentiment: { type: 'string', enum: labels.sentiment },
    stance: { type: 'string', enum: labels.stance },
    quote: { type: 'string', minLength: 1 }
  }
};
const systemPrompt = [
  'Classify only the stated author\'s own sentiment and stance toward the supplied target, using only the supplied synthetic excerpt.',
  'Highest-priority abstention rule: if a standalone excerpt ends in a tag question such as "didn\'t it?" or "isn\'t it?", return uncertain for both sentiment and stance. Positive-sounding words in the question do not establish sincerity or support. Do not output positive/support unless a separate, clear non-question clause states the author\'s view.',
  'Sentiment: positive is clearly favorable; neutral is clearly neither favorable nor unfavorable; negative is clearly unfavorable; mixed is clearly both; uncertain means the excerpt does not establish the author\'s evaluative tone.',
  'Stance: support is clear favor; oppose is clear rejection; conditional is support or opposition only if a stated condition holds; none means the author explicitly has no position; uncertain means the excerpt does not establish the author\'s position.',
  'Classify sentiment and stance independently. Negative emotion is not automatically opposition, and support is not automatically positive sentiment.',
  'Apply abstention overrides before selecting other labels. Sarcasm, irony, rhetorical wording, or a rhetorical tag question without clarifying context requires uncertain sentiment and uncertain stance; never infer support from sarcastic praise.',
  'For a standalone excerpt ending in a tag question, the apparent literal wording does not resolve sincere versus ironic intent. Unless other text explicitly states the author\'s view, choose uncertain for both axes, even when the phrase sounds approving.',
  'A quoted or reported third-party opinion is not the author\'s position. Without clear author endorsement or rejection, stance is uncertain. Without a clear author reaction, sentiment is uncertain.',
  'Explicit indecision, not knowing, or needing more information requires uncertain stance. It also requires uncertain sentiment unless the author separately expresses clear favorable or unfavorable emotion.',
  'Do not use neutral or none to mean missing evidence. If the excerpt does not clearly establish the axis, use uncertain.',
  'Synthetic examples; follow the labels and use only a quote from the current input:',
  'Target: evening service. Excerpt: "That timetable is simply marvelous, isn\'t it?" Output: {"sentiment":"uncertain","stance":"uncertain","quote":"marvelous, isn\'t it?"}',
  'Target: delivery schedule. Excerpt: "Well, the plan worked perfectly, didn\'t it?" Output: {"sentiment":"uncertain","stance":"uncertain","quote":"worked perfectly, didn\'t it?"}',
  'Target: service rollout. Excerpt: "The result went just as we expected, didn\'t it?" Output: {"sentiment":"uncertain","stance":"uncertain","quote":"just as we expected, didn\'t it?"}',
  'Target: library hours. Excerpt: "A neighbor opposes the change. I have not decided what I think." Output: {"sentiment":"uncertain","stance":"uncertain","quote":"I have not decided"}',
  'Target: repair plan. Excerpt: "I do not know whether it will work; we need the inspection first." Output: {"sentiment":"uncertain","stance":"uncertain","quote":"I do not know"}',
  'Target: garden access. Excerpt: "I dislike the noise, but I support keeping the garden open." Output: {"sentiment":"mixed","stance":"support","quote":"I support keeping the garden open"}',
  'Never reuse example quotations. For the current excerpt, return one short, exact, contiguous source quotation. Do not invent dates, targets, evidence, identities, or facts.',
  'Return exactly one JSON object matching the required schema; no reasoning, extra fields, markdown, or commentary. This is a non-actionable development check, not an assessment of any real person.'
].join('\n');

export function validateOutput(text, example) {
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    const trimmed = text.trim();
    const shape = !trimmed
      ? 'empty'
      : !trimmed.startsWith('{')
        ? 'non-object-prefix'
        : !trimmed.endsWith('}')
          ? 'incomplete-or-extra-suffix'
          : 'malformed-object';
    throw new Error(`Model output is not valid JSON (shape=${shape}, bytes=${Buffer.byteLength(text)}).`);
  }
  assert(result && typeof result === 'object' && !Array.isArray(result), 'Expected one JSON object.');
  assert.deepEqual(Object.keys(result).sort(), ['quote', 'sentiment', 'stance'], 'Unexpected model output fields.');
  assert(labels.sentiment.includes(result.sentiment), 'Invalid sentiment label.');
  assert(labels.stance.includes(result.stance), 'Invalid stance label.');
  assert.equal(typeof result.quote, 'string', 'Source quote must be text.');
  assert(result.quote.length > 0 && example.excerpt.includes(result.quote), 'Quoted evidence is not an exact source substring.');
  const quoteWords = result.quote.match(/\S+/gu)?.length ?? 0;
  assert(quoteWords <= quoteLimits.maxWords, `Quoted evidence exceeds ${quoteLimits.maxWords} words (${quoteWords}).`);
  const quoteBytes = Buffer.byteLength(result.quote, 'utf8');
  assert(quoteBytes <= quoteLimits.maxBytes, `Quoted evidence exceeds ${quoteLimits.maxBytes} UTF-8 bytes (${quoteBytes}).`);
  const start = findBoundedQuoteStart(example.excerpt, result.quote);
  assert(start >= 0, 'Quoted evidence is not a whole-word, whitespace-trimmed source span.');
  const startByte = Buffer.byteLength(example.excerpt.slice(0, start), 'utf8');
  const endByte = startByte + Buffer.byteLength(result.quote, 'utf8');
  assert(Buffer.from(result.quote).equals(Buffer.from(example.excerpt).subarray(startByte, endByte)),
    'UTF-8 source byte anchors do not match the quote.');
  const failedAbstentions = (example.mustAbstain ?? []).filter(axis => {
    assert(Object.hasOwn(labels, axis), `Unknown mandatory abstention axis: ${axis}.`);
    return result[axis] !== 'uncertain';
  });
  if (failedAbstentions.length) {
    const observed = failedAbstentions.map(axis => `${axis}=${result[axis]}`).join(', ');
    throw new Error(`Required abstentions did not occur for ${example.id}: ${observed}.`);
  }
  return { ...result, date: example.date, target: example.target, startByte, endByte };
}

export function extractAssistantOutput(transcript, prompt) {
  const prefix = `User:\n${prompt}\n\nAssistant:\n`;
  if (!transcript.startsWith(prefix)) {
    throw new Error(`Runtime transcript did not match the expected assistant boundary (bytes=${Buffer.byteLength(transcript)}).`);
  }
  const output = transcript.slice(prefix.length);
  if (output.includes('[Start thinking]') || output.includes('[End thinking]')) {
    throw new Error(`Model output included a reasoning block (bytes=${Buffer.byteLength(output)}).`);
  }
  return output.trim();
}

export function parsePeakRss(text) {
  assert(/^State:\s/m.test(text), 'Unexpected /proc status format.');
  const match = text.match(/^VmHWM:\s+(\d+)\s+kB$/m);
  // An exiting process (any state) has released its memory map and omits Vm*
  // lines. Such a sample adds nothing; every excerpt still needs one positive sample.
  return match ? Number(match[1]) * 1024 : 0;
}

function peakRssBytes(pid) {
  return readFile(`/proc/${pid}/status`, 'utf8').then(parsePeakRss).catch(error => {
    if (error.code === 'ENOENT') return 0;
    throw error;
  });
}

export function boundedQuotes(excerpt) {
  const words = [...excerpt.matchAll(/\S+/gu)];
  const quotes = new Set();
  for (const [index, first] of words.entries()) {
    for (const last of words.slice(index, index + quoteLimits.maxWords)) {
      const quote = excerpt.slice(first.index, last.index + last[0].length);
      if (Buffer.byteLength(quote, 'utf8') <= quoteLimits.maxBytes) quotes.add(quote);
    }
  }
  return quotes;
}

function findBoundedQuoteStart(excerpt, quote) {
  const words = [...excerpt.matchAll(/\S+/gu)];
  for (const [index, first] of words.entries()) {
    for (const last of words.slice(index, index + quoteLimits.maxWords)) {
      if (excerpt.slice(first.index, last.index + last[0].length) === quote &&
        Buffer.byteLength(quote, 'utf8') <= quoteLimits.maxBytes) return first.index;
    }
  }
  return -1;
}

export function evidenceSchema(excerpt) {
  const quotes = boundedQuotes(excerpt);
  assert(quotes.size, 'Source excerpt has no bounded quotation candidates.');
  return { ...schema, properties: { ...schema.properties, quote: { type: 'string', enum: [...quotes] } } };
}

export async function runOne({ runtime, model, example, systemPrompt, timeoutMs = 60_000 }) {
  assert.equal(typeof systemPrompt, 'string', 'System prompt must be supplied at runtime.');
  const directory = await mkdtemp(join(tmpdir(), 'stakeholder-dev-smoke-'));
  const promptFile = join(directory, 'prompt.txt');
  const schemaFile = join(directory, 'schema.json');
  const outputFile = join(directory, 'result.json');
  const prompt = [
    `Target: ${example.target}`,
    `Observation date: ${example.date}`,
    `Synthetic excerpt: ${JSON.stringify(example.excerpt)}`,
    'Return exactly one JSON object that matches the required schema.'
  ].join('\n');
  const args = [
    '--model', model,
    '--file', promptFile,
    '--system-prompt', systemPrompt,
    '--json-schema-file', schemaFile,
    '--seed', '42',
    '--temperature', '0',
    '--threads', '4',
    '--ctx-size', '2048',
    '--predict', '192',
    '--color', 'off',
    '--no-display-prompt',
    '--no-show-timings',
    '--log-disable',
    '--simple-io',
    // The prompt carries a JSON-encoded excerpt; llama.cpp would otherwise unescape \" and \\.
    '--no-escape',
    '--single-turn',
    '--output-file', outputFile
  ];
  let maxRss = 0;
  let timedOut = false;
  try {
    await writeFile(promptFile, prompt, { mode: 0o600 });
    await writeFile(schemaFile, JSON.stringify(evidenceSchema(example.excerpt)), { mode: 0o600 });
    const started = performance.now();
    const { code, signal, stderrBytes, sampleError } = await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(runtime, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        detached: process.platform !== 'win32',
        env: { ...process.env, HF_HUB_OFFLINE: '1' }
      });
      let stderrBytes = 0;
      let sampler;
      let timer;
      let forceTimer;
      let sampleError;
      let sample;
      const cleanup = () => {
        clearInterval(sampler);
        clearTimeout(timer);
        clearTimeout(forceTimer);
      };
      const terminateGroup = signal => {
        try {
          if (process.platform !== 'win32') process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      };
      const forceStop = () => {
        terminateGroup('SIGTERM');
        forceTimer ??= setTimeout(() => terminateGroup('SIGKILL'), 2_000);
      };
      child.stderr.on('data', chunk => {
        stderrBytes += chunk.length;
      });
      timer = setTimeout(() => {
        timedOut = true;
        forceStop();
      }, timeoutMs);
      child.once('error', error => {
        cleanup();
        rejectPromise(new Error(`Unable to start the pinned local runtime: ${error.message}`));
      });
      child.once('close', (code, signal) => {
        if (timedOut) terminateGroup('SIGKILL');
        cleanup();
        Promise.resolve(sample).then(() => resolvePromise({ code, signal, stderrBytes, sampleError }));
      });
      sampler = setInterval(() => {
        if (sample || sampleError) return;
        sample = peakRssBytes(child.pid).then(bytes => {
          maxRss = Math.max(maxRss, bytes);
        }).catch(error => {
          sampleError = error;
          if (child.exitCode === null && child.signalCode === null) forceStop();
        }).finally(() => {
          sample = undefined;
        });
      }, 200);
    });
    const elapsedMs = Math.round(performance.now() - started);
    if (sampleError) throw new Error(`Unable to measure local runtime RSS: ${sampleError.message}.`);
    if (timedOut) throw new Error(`Local inference exceeded timeout (${timeoutMs} ms).`);
    if (code !== 0) throw new Error(`Local inference exited (${signal || code}); captured stderr bytes: ${stderrBytes}.`);
    const transcript = await readFile(outputFile, 'utf8');
    const result = validateOutput(extractAssistantOutput(transcript, prompt), example);
    return { id: example.id, ...result, elapsedMs, maxRssBytes: maxRss };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!['--runtime', '--model', '--output'].includes(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) {
      throw new Error(`Invalid arguments near ${key}.`);
    }
    result[key.slice(2)] = argv[++i];
  }
  for (const key of ['runtime', 'model', 'output']) assert(result[key], `Missing --${key}.`);
  return result;
}

export function validateExamples(examples) {
  assert(Array.isArray(examples) && examples.length > 0 && examples.length <= 64,
    'Expected between 1 and 64 synthetic excerpts.');
  const ids = new Set();
  for (const example of examples) {
    assert(example && typeof example === 'object' && !Array.isArray(example), 'Expected an excerpt object.');
    assert(Object.keys(example).every(key => ['id', 'date', 'target', 'excerpt', 'mustAbstain'].includes(key)),
      'Unexpected excerpt field; never pass adjudicated labels to inference.');
    // DEV: development; S: frozen 64-excerpt set; X: separately frozen supplement.
    assert.match(example.id, /^(?:DEV|S|X)\d{2}$/);
    assert(!ids.has(example.id), 'Duplicate example ID.');
    ids.add(example.id);
    assert.match(example.date, /^\d{4}-\d{2}-\d{2}$/);
    const date = new Date(`${example.date}T00:00:00.000Z`);
    assert(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === example.date,
      'Invalid observation date.');
    for (const [field, limit] of [['target', 256], ['excerpt', 4096]]) {
      const text = example[field];
      assert(typeof text === 'string' && text.trim() && Buffer.byteLength(text) <= limit &&
        !/[\u0000-\u001f\u007f]/u.test(text), `Invalid ${field}.`);
    }
    if (Object.hasOwn(example, 'mustAbstain')) {
      const axes = example.mustAbstain;
      assert(example.id.startsWith('DEV') && Array.isArray(axes) && new Set(axes).size === axes.length &&
        axes.every(axis => Object.hasOwn(labels, axis)), 'Mandatory labels are for development examples only.');
    }
  }
}

export async function evaluateExamples(examples, { runtime, model, timeoutMs }) {
  validateExamples(examples);
  const results = [];
  const failures = [];
  for (const example of examples) {
    try {
      results.push(await runOne({ runtime, model, timeoutMs, example, systemPrompt }));
    } catch (error) {
      failures.push({ id: example.id, reason: error.message });
    }
  }
  if (failures.length) {
    throw new Error(`${failures.length} synthetic example(s) failed. ${JSON.stringify(failures)}`);
  }
  const times = results.map(row => row.elapsedMs).sort((a, b) => a - b);
  const p95Ms = times[Math.ceil(times.length * 0.95) - 1];
  const summary = {
    examples: results.length,
    validStructuredOutputs: results.length,
    exactSourceQuotes: results.filter(row => row.startByte >= 0 && row.endByte > row.startByte).length,
    requiredAbstentionsPassed: examples.reduce((total, example) =>
      total + (example.mustAbstain ?? []).filter(axis =>
        results.find(result => result.id === example.id)?.[axis] === 'uncertain').length, 0),
    requiredAbstentionsTotal: examples.reduce((total, example) => total + (example.mustAbstain ?? []).length, 0),
    p95Ms,
    maxMs: times.at(-1),
    peakChildRssBytes: Math.max(...results.map(row => row.maxRssBytes)),
    hostMemoryBytes: Number((await readFile('/proc/meminfo', 'utf8')).match(/^MemTotal:\s+(\d+)\s+kB$/m)?.[1]) * 1024,
    developmentLabels: Object.fromEntries(Object.keys(labels).map(axis =>
      [axis, Object.fromEntries([...new Set(results.map(row => row[axis]))].map(label =>
        [label, results.filter(row => row[axis] === label).length]))]))
  };
  assert(summary.validStructuredOutputs === examples.length, 'Incomplete model outputs.');
  assert(summary.exactSourceQuotes === examples.length, 'Some model outputs lack exact source quotes.');
  assert(results.every(row => row.maxRssBytes > 0), 'Unable to record peak child RSS for every excerpt.');
  assert(summary.requiredAbstentionsPassed === summary.requiredAbstentionsTotal, 'A mandatory synthetic abstention failed.');
  assert(summary.p95Ms <= 30_000 && summary.maxMs <= 60_000, 'Inference exceeded the latency gates.');
  assert(Number.isSafeInteger(summary.hostMemoryBytes) && summary.peakChildRssBytes < summary.hostMemoryBytes,
    'Inference exceeded available host memory or host memory could not be measured.');
  return { summary, results };
}

export async function writeEvaluation(output, result) {
  const destination = resolve(output);
  const directory = await mkdtemp(join(dirname(destination), '.evaluation-'));
  try {
    const temporary = join(directory, 'results.json');
    await writeFile(temporary, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    await link(temporary, destination);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const examples = JSON.parse(await readFile(examplesPath, 'utf8'));
  assert(Array.isArray(examples) && examples.length >= 8 && examples.every(row => /^DEV\d{2}$/.test(row?.id)),
    'Expected the development smoke set.');
  const { summary, results } = await evaluateExamples(examples, args);
  await writeEvaluation(args.output, { summary, results });
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Offline synthetic qualification smoke failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
