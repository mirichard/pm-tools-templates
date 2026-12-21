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
    assert.deepEqual(listTemplateFiles(root), ['project-charter.json']);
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
