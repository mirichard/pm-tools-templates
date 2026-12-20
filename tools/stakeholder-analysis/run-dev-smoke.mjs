#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const examplesPath = join(root, 'tools/stakeholder-analysis/development-excerpts.json');
const labels = {
  sentiment: ['positive', 'neutral', 'negative', 'mixed', 'uncertain'],
  stance: ['support', 'oppose', 'conditional', 'none', 'uncertain']
};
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
  'Classify only the stated target in the supplied synthetic excerpt.',
  'Sentiment labels: positive, neutral, negative, mixed, uncertain.',
  'Stance labels: support, oppose, conditional, none, uncertain.',
  'Neutral means the author clearly expresses neither positive nor negative evaluation; none means the author clearly expresses no position.',
  "Do not use neutral or none as substitutes for uncertain. Use uncertain whenever the author's sentiment or stance cannot be determined from the excerpt alone.",
  'Sarcasm, irony, rhetorical wording, hearsay, quoted third-party opinions without author endorsement, and insufficient context require uncertain sentiment and stance.',
  'Examples: "Fantastic, another delay." with no context means uncertain sentiment and stance; "A colleague supports it, but I have not decided." means uncertain sentiment and stance; "I need more evidence before deciding." means uncertain sentiment and stance.',
  'These examples are not input; never reuse their quotations. Quote only an exact substring from the supplied excerpt.',
  'Do not infer a position from quoted third-party speech. Conditional support is conditional.',
  'Return a short exact, contiguous source quotation. Do not invent dates, targets, evidence, identities, or facts.',
  'This is a non-actionable development smoke check, not an assessment of any real person.'
].join(' ');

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
  const start = example.excerpt.indexOf(result.quote);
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

function peakRssBytes(pid) {
  return readFile(`/proc/${pid}/status`, 'utf8').then(text => {
    const match = text.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    return match ? Number(match[1]) * 1024 : 0;
  }).catch(() => 0);
}

export async function runOne({ runtime, model, example, timeoutMs = 60_000 }) {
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
  await writeFile(promptFile, prompt, { mode: 0o600 });
  await writeFile(schemaFile, JSON.stringify(schema), { mode: 0o600 });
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
    '--single-turn',
    '--output-file', outputFile
  ];
  const started = performance.now();
  let maxRss = 0;
  try {
    const { code, signal, stderrBytes } = await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(runtime, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        detached: process.platform !== 'win32',
        env: { ...process.env, HF_HUB_OFFLINE: '1' }
      });
      let stderrBytes = 0;
      let sampler;
      let timer;
      let forceTimer;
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
      child.stderr.on('data', chunk => {
        stderrBytes += chunk.length;
      });
      sampler = setInterval(async () => { maxRss = Math.max(maxRss, await peakRssBytes(child.pid)); }, 200);
      timer = setTimeout(() => {
        terminateGroup('SIGTERM');
        forceTimer = setTimeout(() => terminateGroup('SIGKILL'), 2_000);
      }, timeoutMs);
      child.once('error', error => {
        cleanup();
        rejectPromise(new Error(`Unable to start the pinned local runtime: ${error.message}`));
      });
      child.once('close', (code, signal) => {
        cleanup();
        resolvePromise({ code, signal, stderrBytes });
      });
    });
    const elapsedMs = Math.round(performance.now() - started);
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const examples = JSON.parse(await readFile(examplesPath, 'utf8'));
  assert(Array.isArray(examples) && examples.length >= 8, 'Expected the frozen development smoke set.');
  const ids = new Set();
  for (const example of examples) {
    assert.match(example.id, /^DEV\d{2}$/);
    assert(!ids.has(example.id), 'Duplicate development example ID.');
    ids.add(example.id);
    assert.match(example.date, /^\d{4}-\d{2}-\d{2}$/);
    assert(example.target && example.excerpt && Buffer.byteLength(example.excerpt, 'utf8') <= 4096);
  }
  const results = [];
  const failures = [];
  for (const example of examples) {
    try {
      results.push(await runOne({ ...args, example }));
    } catch (error) {
      failures.push({ id: example.id, reason: error.message });
    }
  }
  if (failures.length) {
    process.stdout.write(`${JSON.stringify({
      examples: examples.length,
      passed: results.length,
      failures
    })}\n`);
    throw new Error(`${failures.length} synthetic development example(s) failed.`);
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
  assert(summary.requiredAbstentionsPassed === summary.requiredAbstentionsTotal, 'A mandatory synthetic abstention failed.');
  assert(summary.p95Ms <= 30_000 && summary.maxMs <= 60_000, 'Development inference exceeded the proposed latency gates.');
  assert(summary.peakChildRssBytes < summary.hostMemoryBytes, 'Inference exceeded available host memory.');
  await writeFile(args.output, `${JSON.stringify({ summary, results }, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Offline synthetic qualification smoke failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
