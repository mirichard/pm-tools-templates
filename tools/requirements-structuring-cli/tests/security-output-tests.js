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
