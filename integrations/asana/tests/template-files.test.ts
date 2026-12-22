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

test('the opened template is rechecked after looking up its directory entry', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-final-link-check-'));
  const original = fs.lstatSync;
  const descriptor = Object.getOwnPropertyDescriptor(fs, 'lstatSync')!;
  const file = path.join(tmp, 'fixture.json');
  let changed = false;
  try {
    fs.writeFileSync(file, '{}');
    const inspect = (filename: fs.PathLike, ...args: any[]) => {
      const result = (original as any)(filename, ...args);
      if (filename === file && !changed) {
        changed = true;
        fs.linkSync(file, path.join(tmp, 'alias.json'));
      }
      return result;
    };
    Object.defineProperty(fs, 'lstatSync', { ...descriptor, value: inspect });
    assert.throws(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
    assert.equal(changed, true);
  } finally {
    Object.defineProperty(fs, 'lstatSync', descriptor);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
