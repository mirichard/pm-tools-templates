import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listTemplateFiles, readTemplateFile, templateIdFromName, writeNewTemplate } from '../src/template-files';

test('normal project template names and selected files remain usable', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  try {
    const root = path.join(tmp, 'templates');
    const id = templateIdFromName('Project Charter');
    assert.equal(id, 'project-charter');
    assert.equal(writeNewTemplate(root, id, '{"template":true}'), path.join(root, 'project-charter.json'));
    assert.equal(listTemplateFiles(root).length, 1);
    assert.equal(listTemplateFiles(root)[0], 'project-charter.json');
    assert.equal(await readTemplateFile(root, 'project-charter.json'), '{"template":true}');
    assert.throws(() => writeNewTemplate(root, id, 'replacement'));
    assert.equal(await readTemplateFile(root, 'project-charter.json'), '{"template":true}');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('generated IDs and selected names cannot redirect outside templates', async () => {
  for (const name of ['../outside', 'a/b', 'a\\b', 'C:other', 'CON', ' ', 'x'.repeat(101)]) {
    assert.throws(() => templateIdFromName(name));
  }
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  try {
    const root = path.join(tmp, 'templates');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(tmp, 'outside.json'), 'sentinel');
    for (const name of ['../outside.json', '..\\outside.json', path.join(tmp, 'outside.json'), 'C:outside.json']) {
      await assert.rejects(() => readTemplateFile(root, name));
    }
    assert.throws(() => writeNewTemplate(root, '../outside', 'replacement'));
    assert.equal(fs.readFileSync(path.join(tmp, 'outside.json'), 'utf8'), 'sentinel');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('linked templates cannot redirect reads or new writes', async () => {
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
      await assert.rejects(() => readTemplateFile(root, id + '.json'));
      assert.throws(() => writeNewTemplate(root, id, 'replacement'));
    }
    assert.equal(fs.readFileSync(outside, 'utf8'), 'sentinel');
    const linkedRoot = path.join(tmp, 'redirect');
    fs.symlinkSync(root, linkedRoot);
    assert.throws(() => listTemplateFiles(linkedRoot));
    assert.throws(() => writeNewTemplate(linkedRoot, 'new', '{}'));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});


test('a replacement after open is rejected before the descriptor is read', async () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-template-'));
  const originalOpen = fs.promises.open;
  try {
    const file = path.join(tmp, 'fixture.json');
    const replacement = path.join(tmp, 'replacement.json');
    fs.writeFileSync(file, 'original');
    fs.writeFileSync(replacement, 'replacement');
    fs.promises.open = (async (...args: Parameters<typeof fs.promises.open>) => {
      const handle = await originalOpen(...args);
      if (args[0] === file) fs.renameSync(replacement, file);
      return handle;
    }) as typeof fs.promises.open;
    await assert.rejects(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
  } finally {
    fs.promises.open = originalOpen;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ordinary UTF-8 templates remain usable but oversized reads and writes fail closed', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-size-'));
  try {
    const exact = 'é'.repeat(1_000_000);
    writeNewTemplate(tmp, 'exact', exact);
    assert.equal(await readTemplateFile(tmp, 'exact.json'), exact);
    assert.throws(() => writeNewTemplate(tmp, 'oversize', exact + 'x'), /supported size/);
    assert.equal(fs.existsSync(path.join(tmp,'oversize.json')), false);
    fs.writeFileSync(path.join(tmp,'large.json'), exact + 'x');
    await assert.rejects(() => readTemplateFile(tmp, 'large.json'), /supported size/);
  } finally { fs.rmSync(tmp, {recursive:true,force:true}); }
});

test('file growth after the opened descriptor check cannot exceed template read limit', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-grow-'));
  const original = fs.promises.open;
  try {
    const file = path.join(tmp,'growing.json');
    fs.writeFileSync(file, 'initial');
    let grown = false;
    fs.promises.open = (async (...args: Parameters<typeof fs.promises.open>) => {
      const handle = await original(...args);
      if (args[0] === file) {
        const read = handle.read.bind(handle);
        handle.read = (async (...parameters: any[]) => {
          if (!grown) { grown = true; fs.appendFileSync(file, Buffer.alloc(2_000_000, 65)); }
          return (read as any)(...parameters);
        }) as typeof handle.read;
      }
      return handle;
    }) as typeof fs.promises.open;
    await assert.rejects(() => readTemplateFile(tmp,'growing.json'), /supported size/);
    assert.equal(grown,true);
  } finally { fs.promises.open = original; fs.rmSync(tmp,{recursive:true,force:true}); }
});

test('a descriptor whose link count changes before the byte read is rejected', async () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-link-race-'));
  const original = fs.promises.open;
  let inspected = 0;
  try {
    const file = path.join(tmp, 'fixture.json');
    fs.writeFileSync(file, '{}');
    fs.promises.open = (async (...args: Parameters<typeof fs.promises.open>) => {
      const handle = await original(...args);
      if (args[0] === file) {
        const stat = handle.stat.bind(handle);
        handle.stat = (async (...parameters: any[]) => {
          if (++inspected === 2) fs.linkSync(file, path.join(tmp, 'alias.json'));
          return (stat as any)(...parameters);
        }) as typeof handle.stat;
      }
      return handle;
    }) as typeof fs.promises.open;
    await assert.rejects(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
    assert.equal(inspected, 2);
  } finally { fs.promises.open = original; fs.rmSync(tmp, {recursive:true,force:true}); }
});
