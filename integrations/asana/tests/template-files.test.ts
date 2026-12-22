import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listTemplateFiles, readTemplateFile, templateIdFromName, writeNewTemplate } from '../src/template-files';

test('normal project template names and selected files remain usable', () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  try {
    const root = path.join(tmp, 'templates');
    const id = templateIdFromName('Project Charter');
    assert.equal(id, 'project-charter');
    assert.equal(writeNewTemplate(root, id, '{"template":true}'), path.join(root, 'project-charter.json'));
    assert.equal(listTemplateFiles(root).length, 1);
    assert.equal(listTemplateFiles(root)[0], 'project-charter.json');
    assert.equal(readTemplateFile(root, 'project-charter.json'), '{"template":true}');
    assert.throws(() => writeNewTemplate(root, id, 'replacement'));
    assert.equal(readTemplateFile(root, 'project-charter.json'), '{"template":true}');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('generated IDs and selected names cannot redirect outside templates', () => {
  for (const name of ['../outside', 'a/b', 'a\\b', 'C:other', 'CON', ' ', 'x'.repeat(101)]) {
    assert.throws(() => templateIdFromName(name));
  }
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  try {
    const root = path.join(tmp, 'templates');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(tmp, 'outside.json'), 'sentinel');
    for (const name of ['../outside.json', '..\\outside.json', path.join(tmp, 'outside.json'), 'C:outside.json']) {
      assert.throws(() => readTemplateFile(root, name));
    }
    assert.throws(() => writeNewTemplate(root, '../outside', 'replacement'));
    assert.equal(fs.readFileSync(path.join(tmp, 'outside.json'), 'utf8'), 'sentinel');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('linked templates cannot redirect reads or new writes', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  try {
    const root = path.join(tmp, 'templates');
    const outside = path.join(tmp, 'outside.json');
    fs.mkdirSync(root);
    fs.writeFileSync(outside, 'sentinel');
    fs.symlinkSync(outside, path.join(root, 'linked.json'));
    fs.linkSync(outside, path.join(root, 'hardlinked.json'));
    for (const id of ['linked', 'hardlinked']) {
      assert.throws(() => readTemplateFile(root, id + '.json'));
      assert.throws(() => writeNewTemplate(root, id, 'replacement'));
    }
    assert.equal(fs.readFileSync(outside, 'utf8'), 'sentinel');
    const linkedRoot = path.join(tmp, 'redirect');
    fs.symlinkSync(root, linkedRoot);
    assert.throws(() => listTemplateFiles(linkedRoot));
    assert.throws(() => writeNewTemplate(linkedRoot, 'new', '{}'));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});


test('a replacement after open is rejected before the descriptor is read', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  const originalOpen = fs.openSync;
  try {
    const file = path.join(tmp, 'fixture.json');
    const replacement = path.join(tmp, 'replacement.json');
    fs.writeFileSync(file, 'original');
    fs.writeFileSync(replacement, 'replacement');
    fs.openSync = ((filename: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
      const fd = originalOpen(filename, flags, mode);
      if (filename === file) fs.renameSync(replacement, file);
      return fd;
    }) as typeof fs.openSync;
    assert.throws(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
  } finally {
    fs.openSync = originalOpen;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('creation refuses to write through a descriptor whose entry was replaced', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-write-'));
  const target = path.join(tmp, 'new.json');
  const displaced = path.join(tmp, 'displaced.json');
  const outside = path.join(tmp, 'outside.json');
  fs.writeFileSync(outside, 'sentinel');
  const originalOpen = fs.openSync;
  const originalWrite = fs.writeFileSync;
  let intercepted = false;
  const swap = () => {
    fs.renameSync(target, displaced);
    fs.symlinkSync(outside, target);
    intercepted = true;
  };
  try {
    fs.openSync = ((filename: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
      const fd = originalOpen(filename, flags, mode);
      if (filename === target) swap();
      return fd;
    }) as typeof fs.openSync;
    // Model the same post-open replacement for writeFileSync's native
    // string-path fast path, which does not call the exported openSync.
    fs.writeFileSync = ((filename: fs.PathOrFileDescriptor, data: any, options?: any) => {
      if (filename !== target) return originalWrite(filename, data, options);
      const fd = originalOpen(target, 'wx', 0o644);
      try {
        swap();
        originalWrite(fd, data, options);
      } finally { fs.closeSync(fd); }
    }) as typeof fs.writeFileSync;
    assert.throws(() => writeNewTemplate(tmp, 'new', 'private template'), /Template file changed/);
    assert.equal(intercepted, true);
    assert.equal(fs.readFileSync(displaced, 'utf8'), '');
    assert.equal(fs.readFileSync(outside, 'utf8'), 'sentinel');
  } finally {
    fs.openSync = originalOpen;
    fs.writeFileSync = originalWrite;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('exclusive descriptor write handles partial UTF-8 writes and detects entry replacement', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-partial-'));
  const originalWrite = fs.writeSync;
  try {
    let calls = 0;
    fs.writeSync = ((fd: number, bytes: Buffer, offset: number, length: number, position: number | null) => {
      calls++;
      return originalWrite(fd, bytes, offset, Math.min(length, 2), position);
    }) as typeof fs.writeSync;
    const json = '{"name":"café — charter"}';
    writeNewTemplate(tmp, 'partial', json);
    assert.ok(calls > 1);
    assert.equal(readTemplateFile(tmp, 'partial.json'), json);
    const target = path.join(tmp, 'changed.json');
    const displaced = path.join(tmp, 'displaced.json');
    const sentinel = path.join(tmp, 'sentinel.json');
    fs.writeSync = originalWrite;
    fs.writeFileSync(sentinel, 'untouched');
    let changed = false;
    fs.writeSync = ((fd: number, bytes: Buffer, offset: number, length: number, position: number | null) => {
      const count = originalWrite(fd, bytes, offset, length, position);
      if (!changed) {
        fs.renameSync(target, displaced);
        fs.symlinkSync(sentinel, target);
        changed = true;
      }
      return count;
    }) as typeof fs.writeSync;
    assert.throws(() => writeNewTemplate(tmp, 'changed', '{"test":true}'), /Template file changed/);
    assert.equal(changed, true);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched');
  } finally {
    fs.writeSync = originalWrite;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('oversized templates are rejected before allocating content', () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-size-'));
  try {
    const file = path.join(tmp, 'large.json');
    fs.closeSync(fs.openSync(file, 'wx'));
    fs.truncateSync(file, 16 * 1024 * 1024 + 1);
    assert.throws(() => readTemplateFile(tmp, 'large.json'), /16 MiB/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
