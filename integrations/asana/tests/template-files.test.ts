import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TemplateDirectory, listTemplateFiles, readTemplateFile, templateIdFromName, writeNewTemplate } from '../src/template-files';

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
  const original = fs.promises.open;
  const descriptor = Object.getOwnPropertyDescriptor(fs.promises, 'open')!;
  try {
    const file = path.join(tmp, 'fixture.json');
    const replacement = path.join(tmp, 'replacement.json');
    fs.writeFileSync(file, 'original');
    fs.writeFileSync(replacement, 'replacement');
    const intercept = async (...args: Parameters<typeof original>) => {
      const handle = await original(...args);
      if (args[0] === file) fs.renameSync(replacement, file);
      return handle;
    };
    Object.defineProperty(fs.promises, 'open', { ...descriptor, value: intercept });
    await assert.rejects(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
  } finally {
    Object.defineProperty(fs.promises, 'open', descriptor);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a hard link introduced while inspecting the directory entry is rejected', async () => {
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
    await assert.rejects(() => readTemplateFile(tmp, 'fixture.json'), /Template file changed/);
    assert.equal(changed, true);
  } finally {
    Object.defineProperty(fs, 'lstatSync', descriptor);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('oversized UTF-8 reads and writes fail, while an exact-boundary file is readable', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-bounded-'));
  try {
    const exact = 'é'.repeat(1_000_000);
    const oneTooLarge = exact + 'x';
    writeNewTemplate(tmp, 'exact', exact);
    assert.equal(await readTemplateFile(tmp, 'exact.json'), exact);
    assert.throws(() => writeNewTemplate(tmp, 'too-large', oneTooLarge), /exceeds supported size/);
    assert.equal(fs.existsSync(path.join(tmp, 'too-large.json')), false);
    fs.writeFileSync(path.join(tmp, 'external.json'), oneTooLarge);
    await assert.rejects(() => readTemplateFile(tmp, 'external.json'), /exceeds supported size/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('growth after descriptor stat is rejected without reading more than the supported bytes', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-growth-'));
  const original = fs.promises.open;
  const descriptor = Object.getOwnPropertyDescriptor(fs.promises, 'open')!;
  const file = path.join(tmp, 'fixture.json');
  let grown = false;
  try {
    fs.writeFileSync(file, '{}');
    const intercept = async (...args: Parameters<typeof original>) => {
      const handle = await original(...args);
      const stat = handle.stat.bind(handle);
      if (args[0] === file) {
        Object.defineProperty(handle, 'stat', { value: async () => {
          const before = await stat();
          if (!grown) {
            grown = true;
            fs.truncateSync(file, 2_000_001);
          }
          return before;
        } });
      }
      return handle;
    };
    Object.defineProperty(fs.promises, 'open', { ...descriptor, value: intercept });
    await assert.rejects(() => readTemplateFile(tmp, 'fixture.json'), /exceeds supported size/);
    assert.equal(grown, true);
  } finally {
    Object.defineProperty(fs.promises, 'open', descriptor);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('directory replacement after opening is rejected even when the name still exists', async () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-root-swap-'));
  const root = path.join(tmp, 'templates');
  const moved = path.join(tmp, 'moved');
  const file = path.join(root, 'fixture.json');
  const original = fs.promises.open;
  const descriptor = Object.getOwnPropertyDescriptor(fs.promises, 'open')!;
  try {
    fs.mkdirSync(root);
    fs.writeFileSync(file, 'original');
    const intercept = async (...args: Parameters<typeof original>) => {
      const handle = await original(...args);
      if (args[0] === file) {
        fs.renameSync(root, moved);
        fs.mkdirSync(root);
        fs.writeFileSync(file, 'replacement');
      }
      return handle;
    };
    Object.defineProperty(fs.promises, 'open', { ...descriptor, value: intercept });
    await assert.rejects(() => readTemplateFile(root, 'fixture.json'), /Template directory changed/);
  } finally {
    Object.defineProperty(fs.promises, 'open', descriptor);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a local ordinary filename remains compatible but reserved or forbidden names are rejected', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-name-'));
  try {
    fs.writeFileSync(path.join(tmp, 'Project Charter.json'), '{}');
    assert.equal(await readTemplateFile(tmp, 'Project Charter.json'), '{}');
    for (const name of ['CON.json', 'AUX.backup.json', 'C:example.json', 'foo?.json']) {
      await assert.rejects(() => readTemplateFile(tmp, name), /Invalid template filename/);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('one directory session bounds aggregate reads and does not mutate the offered names', async () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-session-budget-'));
  try {
    const exactly = 'x'.repeat(2_000_000);
    fs.writeFileSync(path.join(tmp, 'fixture.json'), exactly);
    const directory = new TemplateDirectory(tmp);
    const offered = directory.list();
    offered.push('unlisted.json');
    await assert.rejects(() => directory.read('unlisted.json'), /not an eligible directory entry/);
    for (let i = 0; i < 32; i++) {
      assert.equal((await directory.read('fixture.json')).length, 2_000_000);
    }
    await assert.rejects(() => directory.read('fixture.json'), /session exceeds supported byte budget/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('new template creation refuses a directory replaced during open before writing content', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asana-write-swap-'));
  const root = path.join(tmp, 'templates');
  const moved = path.join(tmp, 'moved');
  const outside = path.join(tmp, 'outside');
  const file = path.join(root, 'fixture.json');
  const dest = path.join(outside, 'fixture.json');
  const originalOpen = fs.openSync;
  const originalWrite = fs.writeFileSync;
  let changed = false;
  function redirect(filename: fs.PathOrFileDescriptor) {
    if (filename === file && !changed) {
      changed = true;
      fs.renameSync(root, moved);
      fs.symlinkSync(outside, root, 'dir');
    }
  }
  try {
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    fs.openSync = ((filename: fs.PathLike, ...args: any[]) => {
      redirect(filename);
      return (originalOpen as any)(filename, ...args);
    }) as typeof fs.openSync;
    fs.writeFileSync = ((filename: fs.PathOrFileDescriptor, ...args: any[]) => {
      redirect(filename);
      return (originalWrite as any)(filename, ...args);
    }) as typeof fs.writeFileSync;
    assert.throws(() => writeNewTemplate(root, 'fixture', 'private-template'), /directory changed|Unsafe template directory/);
    assert.equal(changed, true);
    // Portable Node path opens cannot exclude a concurrent parent's open
    // race entirely; the crucial guarantee is that no content is committed.
    if (fs.existsSync(dest)) assert.equal(fs.readFileSync(dest, 'utf8'), '');
    assert.equal(fs.existsSync(path.join(moved, 'fixture.json')), false);
  } finally {
    fs.openSync = originalOpen;
    fs.writeFileSync = originalWrite;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
