const { constants, promises: fs } = require('node:fs');
const path = require('node:path');
const { prepare, review, exportReviewed, decode, MAX_SOURCE } = require('./transcript');

const MAX_JSON = 16 * MAX_SOURCE;

async function boundedRead(file, max, label) {
  const fd = await fs.open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size > max) throw new Error(`${label} must be a regular file no larger than ${max} bytes.`);
    const buffer = Buffer.alloc(Math.min(stat.size + 1, max + 1));
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await fd.read(buffer, offset, buffer.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error(`${label} changed while reading; use a stable local file.`);
    return buffer.subarray(0, offset);
  } finally {
    await fd.close();
  }
}

async function readSource(file) {
  if (!['.txt', '.md'].includes(path.extname(file).toLowerCase())) throw new Error('Provide a sanitized local .txt or .md transcript.');
  return boundedRead(file, MAX_SOURCE, 'Transcript');
}

async function readJson(file) {
  const text = decode(await boundedRead(file, MAX_JSON, 'Review JSON'), 'Review JSON');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid review/workset JSON; check syntax before retrying.');
  }
}

function jsonText(value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(text) > MAX_JSON) throw new Error('Review/workset exceeds 16 MiB; use smaller review batches or transcripts.');
  return text;
}

async function writeNew(file, content) {
  const fd = await fs.open(file, 'wx', 0o600);
  try {
    await fd.writeFile(content);
  } catch (error) {
    await fd.close();
    await fs.unlink(file);
    throw error;
  }
  await fd.close();
}

function registerTranscript(program, log, errorLog) {
  const group = program.command('transcript').description('Prepare and review sanitized transcripts locally; no provider calls');
  const handle = (action) => async (...args) => {
    try {
      await action(...args);
    } catch (error) {
      errorLog(`Transcript: ${error.message}`);
      process.exitCode = 1;
    }
  };
  group.command('prepare <input> <workset>')
    .description('Extract review candidates with exact UTF-8 source anchors')
    .action(handle(async (input, output) => {
      const data = prepare(await readSource(input));
      await writeNew(output, jsonText(data));
      log(`Prepared ${data.candidates.length} candidates from ${data.turns.length} turns. Review before export.`);
    }));
  group.command('review <input> <workset> <decisions> <reviewed-workset>')
    .description('Append explicit decisions to a new workset revision')
    .action(handle(async (input, workset, decisions, output) => {
      const data = review(await readJson(workset), await readSource(input), await readJson(decisions));
      await writeNew(output, jsonText(data));
      log(`Recorded review revision ${data.reviews.length}.`);
    }));
  group.command('export <input> <reviewed-workset> <new-output-dir>')
    .description('Export reviewed Markdown and a separate local evidence mapping')
    .action(handle(async (input, workset, destination) => {
      const { markdown, evidence } = exportReviewed(await readJson(workset), await readSource(input));
      const data = jsonText(evidence);
      const directory = path.resolve(destination);
      const requirements = path.join(directory, 'requirements.md');
      const mapping = path.join(directory, 'evidence.json');
      await fs.mkdir(directory, { mode: 0o700 });
      let written = false;
      try {
        await writeNew(requirements, markdown);
        written = true;
        await writeNew(mapping, data);
      } catch (error) {
        if (written) await fs.unlink(requirements);
        await fs.rmdir(directory);
        throw error;
      }
      log(`Exported ${evidence.requirements.length} reviewed requirements. Keep evidence.json local.`);
    }));
}

module.exports = { registerTranscript };
