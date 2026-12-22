const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { safeWriteText, safeWriteJSON } = require('../src/security');

function fixture(test) {
  return async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'requirements-output-'));
    try {
      const root = path.join(dir, 'output');
      await fs.mkdir(root);
      const outside = path.join(dir, 'outside.txt');
      await fs.writeFile(outside, 'preserve');
      await test(root, outside);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  };
}

module.exports = [
  ['Generated text rejects a leaf symbolic link without changing its target', fixture(async (root, outside) => {
    const dest = path.join(root, 'report.md');
    await fs.symlink(outside, dest);
    await assert.rejects(safeWriteText(dest, 'unsafe', 'utf8', { rootDir: root }));
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
  })],
  ['Generated JSON rejects a hard link without changing its target', fixture(async (root, outside) => {
    const dest = path.join(root, 'report.json');
    await fs.link(outside, dest);
    await assert.rejects(safeWriteJSON(dest, { content: 'unsafe' }, { rootDir: root }));
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
  })],
  ['Generated writes reject an outside path instead of silently redirecting it', fixture(async (root, outside) => {
    await assert.rejects(safeWriteText(outside, 'unsafe', 'utf8', { rootDir: root }));
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
    assert.deepEqual(await fs.readdir(root), []);
  })],
  ['Generated writes reject a dangling symbolic link without creating its target', fixture(async (root, outside) => {
    const absent = `${outside}.missing`;
    const dest = path.join(root, 'report.json');
    await fs.symlink(absent, dest);
    await assert.rejects(safeWriteJSON(dest, { content: 'unsafe' }, { rootDir: root }));
    await assert.rejects(fs.stat(absent), { code: 'ENOENT' });
  })],
  ['Generated output refuses a symlinked root without writing outside', fixture(async (root, outside) => {
    const external = path.dirname(outside);
    await fs.rmdir(root);
    await fs.symlink(external, root, 'dir');
    await assert.rejects(safeWriteText(path.join(root, 'outside.txt'), 'unsafe', 'utf8', { rootDir: root }));
    await assert.rejects(safeWriteJSON(path.join(root, 'new.json'), { content: 'unsafe' }, { rootDir: root }));
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
    await assert.rejects(fs.stat(path.join(external, 'new.json')), { code: 'ENOENT' });
  })],
  ['New and existing regular outputs preserve content and support ordinary overwrites', fixture(async (root) => {
    const dest = path.join(root, 'report.md');
    await safeWriteText(dest, 'first multiline\nreport\n', 'utf8', { rootDir: root });
    assert.equal(await fs.readFile(dest, 'utf8'), 'first multiline\nreport\n');
    await safeWriteText(dest, 'short', 'utf8', { rootDir: root });
    assert.equal(await fs.readFile(dest, 'utf8'), 'short');
    const json = path.join(root, 'report.json');
    await safeWriteJSON(json, { text: 'ok' }, { rootDir: root });
    assert.deepEqual(JSON.parse(await fs.readFile(json, 'utf8')), { text: 'ok' });
  })],
];

module.exports.push(['A missing generated directory beneath a symlink is not created outside', fixture(async (root, outside) => {
  const external = path.dirname(outside);
  await fs.rmdir(root);
  await fs.symlink(external, root, 'dir');
  const nested = path.join(root, 'new-directory');
  await assert.rejects(safeWriteText(path.join(nested, 'report.md'), 'unsafe', 'utf8', { rootDir: nested }));
  await assert.rejects(fs.stat(path.join(external, 'new-directory')), { code: 'ENOENT' });
})]);

const { writeSafe, readSafeIfExists } = require('../src/nfr-output');
const nativeFs = require('node:fs');

module.exports.push(
  ['Generated NFR reads refuse hardlinked file contents', fixture(async (root, outside) => {
    const file = path.join(root, 'generated.json');
    await fs.link(outside, file);
    await assert.rejects(readSafeIfExists(file), /Unsafe NFR output/);
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
  })],
  ['Fresh NFR output checks link count before committing content', fixture(async (root) => {
    const file = path.join(root, 'generated.json');
    const alias = path.join(root, 'alias.txt');
    const open = nativeFs.promises.open;
    nativeFs.promises.open = async (name, ...args) => {
      const handle = await open.call(nativeFs.promises, name, ...args);
      if (name === file) await fs.link(file, alias);
      return handle;
    };
    try {
      await assert.rejects(writeSafe(file, 'synthetic content'), /Unsafe NFR output/);
      assert.equal(await fs.readFile(alias, 'utf8'), '');
    } finally { nativeFs.promises.open = open; }
  })],
  ['Regular NFR files support reads, exclusive writes and force replacement', fixture(async (root) => {
    const file = path.join(root, 'generated.json');
    assert.equal(await readSafeIfExists(file), null);
    await writeSafe(file, 'original');
    assert.equal(await readSafeIfExists(file), 'original');
    await assert.rejects(writeSafe(file, 'unrequested'));
    await writeSafe(file, 'updated', true);
    assert.equal(await readSafeIfExists(file), 'updated');
  })]
);

// Exercise the real CLI init callback in isolation with the actual security
// writer and filesystem, without loading provider clients or starting an LLM.
async function runInit(root, confirm, onRead = null, logs = []) {
  const vm = require('node:vm');
  const source = await fs.readFile(path.join(__dirname, '../src/index.js'), 'utf8');
  const start = source.indexOf(".command('init')");
  const bodyStart = source.indexOf('.action(', start) + '.action('.length;
  const bodyEnd = source.indexOf('\n  });', bodyStart) + '\n  }'.length;
  const init = vm.runInNewContext('(' + source.slice(bodyStart, bodyEnd) + ')', {
    path, __dirname: path.join(__dirname, '../src'),
    process: { cwd: () => root },
    fs: {
      ...fs,
      pathExists: async p => fs.access(p).then(() => true, () => false),
      copy: (src, dest) => fs.copyFile(src, dest),
      readFile: async (...args) => {
        if (onRead) await onRead();
        return fs.readFile(...args);
      }
    },
    inquirer: { prompt: async () => ({ overwrite: await confirm() }) },
    chalk: { yellow: String, green: String, dim: String },
    terminalLog: value => logs.push(value),
    ...require('../src/security')
  });
  await init();
}

const templateName = 'requirements-input.md';
module.exports.push(
  ['Init creates the exact bundled template and supports explicit ordinary overwrite', fixture(async root => {
    const dest = path.join(root, templateName);
    const expected = await fs.readFile(path.join(__dirname, '../templates', templateName), 'utf8');
    await runInit(root, async () => { throw new Error('unexpected prompt'); });
    assert.equal(await fs.readFile(dest, 'utf8'), expected);
    await fs.writeFile(dest, 'keep this');
    await runInit(root, async () => false);
    assert.equal(await fs.readFile(dest, 'utf8'), 'keep this');
    await runInit(root, async () => true);
    assert.equal(await fs.readFile(dest, 'utf8'), expected);
  })],
  ['Init refuses linked destinations even when ordinary overwrite is confirmed', fixture(async (root, outside) => {
    const dest = path.join(root, templateName);
    for (const link of [fs.symlink, fs.link]) {
      await link(outside, dest);
      await assert.rejects(runInit(root, async () => true));
      assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
      await fs.unlink(dest);
    }
  })],
  ['Init retains a destination substituted after the overwrite prompt', fixture(async root => {
    const dest = path.join(root, templateName);
    await fs.writeFile(dest, 'original');
    await assert.rejects(runInit(root, async () => {
      await fs.rename(dest, dest + '.original');
      await fs.writeFile(dest, 'substituted');
      return true;
    }));
    assert.equal(await fs.readFile(dest, 'utf8'), 'substituted');
    assert.equal(await fs.readFile(dest + '.original', 'utf8'), 'original');
  })],
  ['Init refuses an unexpectedly created destination without an overwrite prompt', fixture(async root => {
    const dest = path.join(root, templateName);
    await assert.rejects(runInit(root, async () => { throw new Error('unexpected prompt'); }, async () => {
      await fs.writeFile(dest, 'concurrent output');
    }));
    assert.equal(await fs.readFile(dest, 'utf8'), 'concurrent output');
  })],
  ['Pipeline output preparation refuses redirected ancestors before provider work', fixture(async (root, outside) => {
    const { prepareGeneratedOutputRoot } = require('../src/security');
    const redirected = path.join(root, 'redirect');
    await fs.symlink(path.dirname(outside), redirected, 'dir');
    await assert.rejects(prepareGeneratedOutputRoot(path.join(redirected, 'new')));
    await assert.rejects(fs.stat(path.join(path.dirname(outside), 'new')), { code: 'ENOENT' });
    const ordinary = path.join(root, 'ordinary', 'nested');
    await prepareGeneratedOutputRoot(ordinary);
    assert.deepEqual(await fs.readdir(ordinary), []);
  })]
);

const { appendSectionIfMissing, rebuildSectionSafe } = require('../src/nfr-output');
const NFR_LIMIT = 8 * 1024 * 1024;
module.exports.push(
  ['NFR output refuses oversized reads, append and rebuild without modification', fixture(async root => {
    const dest = path.join(root, 'large.feature');
    await fs.writeFile(dest, 'marker');
    await fs.truncate(dest, NFR_LIMIT + 1);
    await assert.rejects(readSafeIfExists(dest), /maximum supported size/);
    await assert.rejects(appendSectionIfMissing(dest, 'missing', 'section'), /maximum supported size/);
    await assert.rejects(rebuildSectionSafe(dest, 'marker', 'section'), /maximum supported size/);
    assert.equal((await fs.stat(dest)).size, NFR_LIMIT + 1);
  })],
  ['NFR output refuses oversized append before writing', fixture(async root => {
    const dest = path.join(root, 'limit.feature');
    await fs.writeFile(dest, 'x'.repeat(NFR_LIMIT));
    const before = await fs.stat(dest);
    await assert.rejects(appendSectionIfMissing(dest, 'missing', 'section'), /maximum supported size/);
    assert.equal((await fs.stat(dest)).size, before.size);
  })],
  ['NFR output rejects malformed UTF-8 without rewriting it', fixture(async root => {
    const dest = path.join(root, 'malformed.feature');
    const bytes = Buffer.from([0xff, 0x6d, 0x61, 0x72, 0x6b, 0x65, 0x72]);
    await fs.writeFile(dest, bytes);
    await assert.rejects(readSafeIfExists(dest));
    await assert.rejects(rebuildSectionSafe(dest, 'marker', 'section'));
    assert.deepEqual(await fs.readFile(dest), bytes);
  })],
  ['NFR output preserves UTF-8 and BOM during normal rebuild and append', fixture(async root => {
    const dest = path.join(root, 'valid.feature');
    await fs.writeFile(dest, '\ufeffé\nmarkerOLD');
    assert.equal(await readSafeIfExists(dest), '\ufeffé\nmarkerOLD');
    await rebuildSectionSafe(dest, 'marker', '\nmarkerNEW');
    assert.equal(await readSafeIfExists(dest), '\ufeffé\nmarkerNEW');
    assert.equal(await appendSectionIfMissing(dest, 'absent', '\nother'), true);
    assert.equal(await appendSectionIfMissing(dest, 'other', '\nother'), false);
    assert.equal(await readSafeIfExists(dest), '\ufeffé\nmarkerNEW\nother');
  })]
);

module.exports.push(
  ['NFR output rejects growth after the initial descriptor stat', fixture(async root => {
    const dest = path.join(root, 'growing.feature');
    await fs.writeFile(dest, 'initial');
    const open = nativeFs.promises.open;
    nativeFs.promises.open = async (name, ...args) => {
      const handle = await open.call(nativeFs.promises, name, ...args);
      if (name !== dest) return handle;
      const stat = handle.stat.bind(handle);
      let first = true;
      handle.stat = async () => {
        const result = await stat();
        if (first) { first = false; await fs.appendFile(dest, 'grown'); }
        return result;
      };
      return handle;
    };
    try { await assert.rejects(readSafeIfExists(dest), /changed while being read/); }
    finally { nativeFs.promises.open = open; }
  })],
  ['NFR output accepts a regular exact-limit UTF-8 file', fixture(async root => {
    const dest = path.join(root, 'exact.feature');
    await fs.writeFile(dest, 'é'.repeat(NFR_LIMIT / 2));
    assert.equal(Buffer.byteLength(await readSafeIfExists(dest), 'utf8'), NFR_LIMIT);
  })]
);
module.exports.push(
  ['NFR output refuses an append if concurrent growth reaches the limit before the write check', fixture(async root => {
    const dest = path.join(root, 'late-growth.feature');
    await fs.writeFile(dest, 'initial');
    const open = nativeFs.promises.open;
    nativeFs.promises.open = async (name, ...args) => {
      const handle = await open.call(nativeFs.promises, name, ...args);
      if (name !== dest) return handle;
      const stat = handle.stat.bind(handle);
      let calls = 0;
      handle.stat = async () => {
        const result = await stat();
        if (++calls === 2) {
          // The read has finished and its final stat obtained. Grow before append's
          // next size check, without changing the descriptor identity.
          await fs.truncate(dest, NFR_LIMIT);
        }
        return result;
      };
      return handle;
    };
    try {
      await assert.rejects(appendSectionIfMissing(dest, 'missing', 'section'), /maximum supported size/);
      assert.equal((await fs.stat(dest)).size, NFR_LIMIT);
    } finally { nativeFs.promises.open = open; }
  })]
);

module.exports.push(
  ['Structured response envelopes are bounded before fence extraction', () => {
    const { validateStructuredResponse } = require('../src/security');
    const options = { maxTotalLength: 64 };
    assert.deepEqual(validateStructuredResponse('before\n```json\n{"ok":true}\n```', options), {ok:true});
    assert.throws(() => validateStructuredResponse('x'.repeat(5000) + '\n```json\n{"ok":true}\n```', options), /envelope exceeds/);
    assert.throws(() => validateStructuredResponse({ok:true}, options), /must be text/);
  }],
  ['Generated child names reject cross-platform path and device syntax', fixture(async root => {
    const { buildContainedChildPath } = require('../src/security');
    assert.equal(buildContainedChildPath(root, 'project report.feature'), path.join(root, 'project report.feature'));
    for (const name of ['..\\escape.md', 'C:output.md', 'output.md:stream', 'nul.txt', 'CON.json', 'file.md.', 'file.md ', 'line\nfeed.md']) {
      assert.throws(() => buildContainedChildPath(root, name), /application-controlled names/);
    }
  })],
  ['Provider diagnostics do not retain credential fragments in quoted or multi-part values', () => {
    const { sanitizeErrorPayload } = require('../src/security');
    for (const message of [
      '{"authorization":"Bearer synthetic-one","password":"synthetic-two words"}',
      'Cookie: id=synthetic-one; session=synthetic-two',
      'Basic synthetic-one',
      'password="synthetic-one synthetic-two"'
    ]) {
      const redacted = sanitizeErrorPayload({provider:'fixture', status:401, message, requestId:'req-123'});
      assert.doesNotMatch(JSON.stringify(redacted), /synthetic-one|synthetic-two/);
      assert.match(redacted.message, /REDACTED/);
      assert.equal(redacted.requestId, 'req-123');
    }
    assert.equal(sanitizeErrorPayload({message:'Request exceeded token limit'}).message, 'Request exceeded token limit');
  }]
);

const LLMClient = require('../src/llm-client');

function traceClient(directory) {
  const client = new LLMClient();
  client.provider = 'openai';
  client.model = 'synthetic';
  client.traceDir = directory;
  return client;
}

module.exports.push(
  ['Prompt traces are private and contain no remote response', fixture(async root => {
    const dir = path.join(root, 'traces');
    const client = traceClient(dir);
    const oldMask = process.umask(0o022);
    try {
      await client._saveTrace([{ role: 'user', content: 'synthetic confidential requirements' }]);
      const names = await fs.readdir(dir);
      assert.equal(names.length, 1);
      const dest = path.join(dir, names[0]);
      if (process.platform !== 'win32') assert.equal((await fs.stat(dest)).mode & 0o777, 0o600);
      const trace = JSON.parse(await fs.readFile(dest, 'utf8'));
      assert.equal(trace.messages[0].content, 'synthetic confidential requirements');
      assert.equal(trace.response, '[REDACTED_REMOTE_RESPONSE]');
    } finally { process.umask(oldMask); }
  })],
  ['Prompt trace preparation refuses redirected ancestors before creating directories', fixture(async (root, outside) => {
    const external = path.dirname(outside);
    const redirect = path.join(root, 'redirected');
    await fs.symlink(external, redirect, 'dir');
    const client = traceClient(path.join(redirect, 'new-traces'));
    await assert.rejects(client._saveTrace([{ role: 'user', content: 'synthetic' }]));
    await assert.rejects(fs.stat(path.join(external, 'new-traces')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(outside, 'utf8'), 'preserve');
  })],
  ['Same-millisecond traces remain distinct and existing records are never overwritten', fixture(async root => {
    const client = traceClient(root);
    const NativeDate = Date;
    const fixedTime = NativeDate.parse('2020-02-03T04:05:06.789Z');
    const previous = path.join(root, 'trace-2020-02-03T04-05-06-789Z.json');
    await fs.writeFile(previous, 'previous trace');
    global.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixedTime])); }
    };
    try {
      await Promise.all([
        client._saveTrace([{ role: 'user', content: 'first' }]),
        client._saveTrace([{ role: 'user', content: 'second' }])
      ]);
    } finally { global.Date = NativeDate; }
    assert.equal(await fs.readFile(previous, 'utf8'), 'previous trace');
    const names = (await fs.readdir(root)).filter(name => name !== path.basename(previous));
    assert.equal(names.length, 2);
    const values = [];
    for (const name of names) values.push(JSON.parse(await fs.readFile(path.join(root, name), 'utf8')).messages[0].content);
    assert.deepEqual(values.sort(), ['first', 'second']);
  })],
  ['Private exclusive JSON never replaces an existing file or silently uses nonexclusive mode', fixture(async root => {
    const dest = path.join(root, 'trace.json');
    await fs.writeFile(dest, 'existing trace');
    await assert.rejects(safeWriteJSON(dest, { prompt: 'synthetic' }, { rootDir: root, privateFile: true, exclusive: true }));
    assert.equal(await fs.readFile(dest, 'utf8'), 'existing trace');
    await assert.rejects(safeWriteJSON(path.join(root, 'new.json'), { prompt: 'synthetic' }, { rootDir: root, privateFile: true }));
    await assert.rejects(fs.stat(path.join(root, 'new.json')), { code: 'ENOENT' });
  })]
);

module.exports.push(
  ['Generated child paths refuse symlinked ancestors even before a new directory exists', fixture(async (root, outside) => {
    const { buildContainedChildPath } = require('../src/security');
    const redirect = path.join(root, 'redirect');
    await fs.symlink(path.dirname(outside), redirect, 'dir');
    assert.throws(() => buildContainedChildPath(path.join(redirect, 'not-created'), 'report.md'), /redirect|Unsafe/);
  })],
  ['NFR primitives refuse a symlinked parent for read, write, update and rollback', fixture(async (root, outside) => {
    const { assertGenerationOutputAvailable, removeIfSameFile } = require('../src/nfr-output');
    const redirect = path.join(root, 'redirect');
    await fs.symlink(path.dirname(outside), redirect, 'dir');
    const target = path.join(redirect, path.basename(outside));
    const entry = await fs.stat(outside);
    assert.throws(() => assertGenerationOutputAvailable(target, true), /Unsafe NFR output|redirect/);
    await assert.rejects(readSafeIfExists(target), /Unsafe NFR output|redirect/);
    await assert.rejects(writeSafe(target, 'unwanted', true), /Unsafe NFR output|redirect/);
    await assert.rejects(appendSectionIfMissing(target, 'marker', 'unwanted'), /Unsafe NFR output|redirect/);
    await assert.rejects(rebuildSectionSafe(target, 'preserve', 'unwanted'), /Unsafe NFR output|redirect/);
    await assert.rejects(removeIfSameFile({path:target, dev:entry.dev, ino:entry.ino}), /Unsafe NFR output|redirect/);
    assert.equal(await fs.readFile(outside,'utf8'),'preserve');
    const absent = path.join(redirect,'new.md');
    await assert.rejects(writeSafe(absent, 'unwanted'), /Unsafe NFR output|redirect/);
    assert.equal(await fs.stat(path.join(path.dirname(outside),'new.md')).then(()=>true,()=>false),false);
  })]
);
