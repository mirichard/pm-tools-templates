import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/generate-docs.js', import.meta.url));
for (const scenario of ['ordinary', 'docs-link', 'templates-link', 'index-link', 'output-link', 'output-hardlink', 'catalog-link', 'duplicate']) {
  test(`docs generator ${scenario} preserves existing unrelated data`, () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-generation-')));
    try {
      const root = path.join(temp, 'repo');
      const outside = path.join(temp, 'outside');
      const docs = path.join(root, 'docs');
      const output = path.join(docs, 'templates');
      fs.mkdirSync(path.join(root, 'templates'), { recursive: true });
      fs.mkdirSync(outside);
      const external = path.join(outside, 'example.md');
      fs.writeFileSync(external, 'outside fixture');
      fs.writeFileSync(path.join(outside,'index.md'), 'outside index');
      if (scenario === 'docs-link') {
        fs.mkdirSync(path.join(outside,'templates'));
        fs.symlinkSync(outside, docs, 'dir');
      } else {
        fs.mkdirSync(docs);
        if (scenario === 'templates-link') fs.symlinkSync(outside,output,'dir');
        else fs.mkdirSync(output);
      }
      if (scenario === 'index-link') fs.symlinkSync(external,path.join(docs,'index.md'));
      if (scenario === 'output-link') fs.symlinkSync(external,path.join(output,'example.md'));
      if (scenario === 'output-hardlink') fs.linkSync(external,path.join(output,'example.md'));
      const item = { title:'Example', path:'templates/example.md', methodology:'agile', complexity:'low', tags:['one'], description:'Example description', size:42 };
      const templates = [item];
      if (scenario === 'duplicate') templates.push({...item, path:'another/example.md', title:'Duplicate'});
      const data = JSON.stringify({totalTemplates:templates.length, statistics:{recentlyUpdated:1,byTags:{one:1},byMethodology:{agile:1},byComplexity:{low:1}},templates});
      if (scenario === 'catalog-link') {
        fs.writeFileSync(path.join(outside,'catalog.json'),data);
        fs.symlinkSync(path.join(outside,'catalog.json'),path.join(root,'templates/templates.json'));
      } else fs.writeFileSync(path.join(root,'templates/templates.json'),data);
      if (scenario === 'ordinary') {
        fs.writeFileSync(path.join(docs,'index.md'),'old index');
        fs.writeFileSync(path.join(output,'example.md'),'old output');
      }
      const r = spawnSync(process.execPath,[cli],{cwd:root,encoding:'utf8'});
      if (scenario === 'ordinary') {
        assert.equal(r.status,0,r.stderr);
        assert.match(fs.readFileSync(path.join(docs,'index.md'),'utf8'), /Repository Statistics/);
        assert.match(fs.readFileSync(path.join(output,'example.md'),'utf8'), /Example description/);
        assert.deepEqual(fs.readdirSync(output),['example.md']);
      } else assert.notEqual(r.status,0,r.stdout);
      assert.equal(fs.readFileSync(external,'utf8'),'outside fixture');
      assert.equal(fs.readFileSync(path.join(outside,'index.md'),'utf8'),'outside index');
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  });
}

for (const grow of [false, true]) {
  test('docs catalog byte limit preserves prior outputs' + (grow ? ' on growth after open' : ''), () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-catalog-limit-')));
    try {
      fs.mkdirSync(path.join(temp, 'templates'));
      fs.mkdirSync(path.join(temp, 'docs'));
      const catalog = path.join(temp, 'templates/templates.json');
      const output = path.join(temp, 'docs/index.md');
      const doc = JSON.stringify({ totalTemplates: 1, statistics: { recentlyUpdated: 1, byTags: { one: 1 }, byMethodology: { agile: 1 }, byComplexity: { low: 1 } }, templates: [{ title: 'Example', path: 'templates/example.md', methodology: 'agile', complexity: 'low', tags: ['one'], description: 'Ordinary example', size: 42 }] });
      fs.writeFileSync(catalog, grow ? doc : doc + ' '.repeat(8 * 1024 * 1024));
      fs.writeFileSync(output, 'prior good output');
      const args = [];
      if (grow) {
        const hook = path.join(temp, 'grow.cjs');
        fs.writeFileSync(hook, `const fs = require('fs');
const original = fs.readSync; let grown = false;
fs.readSync = function (...args) {
  if (!grown && fs.fstatSync(args[0]).size === ${Buffer.byteLength(doc)}) {
    grown = true; fs.appendFileSync(${JSON.stringify(catalog)}, ' '.repeat(8 * 1024 * 1024));
  }
  return original.apply(this, args);
};`);
        args.push('--require', hook);
      }
      const result = spawnSync(process.execPath, [...args, cli], { cwd: temp, encoding: 'utf8' });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /catalog exceeds 8 MiB/);
      assert.equal(fs.readFileSync(output, 'utf8'), 'prior good output');
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });
}

test('failed generated documentation write cleans up only its own stage', async () => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-stage-cleanup-')));
  const output = path.join(temp, 'index.md');
  const open = fs.promises.open;
  try {
    fs.writeFileSync(output, 'prior good index');
    const { replaceGeneratedFile } = await import('../scripts/generate-docs.js');
    fs.promises.open = async function (...args) {
      const handle = await open.apply(this, args);
      handle.writeFile = async () => { throw new Error('synthetic write error'); };
      return handle;
    };
    await assert.rejects(() => replaceGeneratedFile(temp, 'index.md', 'trusted new index'), /synthetic write error/);
    assert.equal(fs.readFileSync(output,'utf8'), 'prior good index');
    assert.deepEqual(fs.readdirSync(temp), ['index.md']);
  } finally {
    fs.promises.open = open;
    fs.rmSync(temp, {recursive:true,force:true});
  }
});

for (const invalid of ['invalid-tags', 'outside-path', 'absolute-path']) {
  test('invalid catalog entry is rejected before changing existing documentation: ' + invalid, () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-preflight-')));
    try {
      fs.mkdirSync(path.join(temp,'templates'));
      fs.mkdirSync(path.join(temp,'docs/templates'), {recursive:true});
      const oldIndex = path.join(temp,'docs/index.md');
      const oldTemplate = path.join(temp,'docs/templates/example.md');
      fs.writeFileSync(oldIndex, 'previous index');
      fs.writeFileSync(oldTemplate, 'previous template');
      const item = {title:'Example', path:'templates/example.md', methodology:'agile', complexity:'low', tags:['one'],description:'Example description',size:42};
      const second = {...item, path:'templates/second.md'};
      if (invalid === 'invalid-tags') second.tags = null;
      if (invalid === 'outside-path') second.path = '../outside/second.md';
      if (invalid === 'absolute-path') second.path = '/outside/second.md';
      fs.writeFileSync(path.join(temp,'templates/templates.json'), JSON.stringify({totalTemplates:2,statistics:{recentlyUpdated:1,byTags:{one:2},byMethodology:{agile:2},byComplexity:{low:2}},templates:[item,second]}));
      const result = spawnSync(process.execPath,[cli],{cwd:temp,encoding:'utf8'});
      assert.notEqual(result.status,0);
      assert.equal(fs.readFileSync(oldIndex,'utf8'),'previous index');
      assert.equal(fs.readFileSync(oldTemplate,'utf8'),'previous template');
      assert.equal(fs.existsSync(path.join(temp,'docs/templates/second.md')),false);
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  });
}


for (const type of ['stage-symlink', 'stage-replacement', 'directory-replacement', 'failed-stage-replacement']) {
  test('generated documentation rejects concurrent substitution: ' + type, async () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-stage-identity-')));
    const directory = path.join(base, 'docs');
    const savedDirectory = path.join(base, 'saved-docs');
    const output = path.join(directory, 'index.md');
    const outside = path.join(base, 'outside.md');
    fs.mkdirSync(directory);
    fs.writeFileSync(output, 'previous good output');
    fs.writeFileSync(outside, 'unrelated outside');
    const originalWrite = fs.writeFileSync;
    const originalOpen = fs.promises.open;
    let replacement;
    try {
      const { replaceGeneratedFile } = await import('../scripts/generate-docs.js');
      fs.promises.open = async function (...args) {
        const handle = await originalOpen.apply(this, args);
        const write = handle.writeFile.bind(handle);
        handle.writeFile = async function (...writeArgs) {
          const result = await write(...writeArgs);
          if (!replacement) {
          const stage = fs.readdirSync(directory).find(name => name.endsWith('.tmp'));
          assert.ok(stage);
          const stageFile = path.join(directory, stage);
          replacement = stageFile;
          if (type === 'directory-replacement') {
            fs.renameSync(directory, savedDirectory);
            fs.mkdirSync(directory);
            originalWrite.call(this, output, 'replacement directory output');
            originalWrite.call(this, replacement, 'replacement directory stage');
          } else {
            fs.unlinkSync(stageFile);
            if (type === 'stage-symlink') fs.symlinkSync(outside, replacement);
            else originalWrite.call(this, replacement, 'replacement stage');
          }
          if (type === 'failed-stage-replacement') throw new Error('synthetic write interruption');
        }
          return result;
        };
        return handle;
      };
      await assert.rejects(() => replaceGeneratedFile(directory, 'index.md', 'trusted new output'));
      assert.equal(fs.readFileSync(outside,'utf8'), 'unrelated outside');
      assert.ok(replacement);
      if (type === 'directory-replacement') {
        assert.equal(fs.readFileSync(path.join(savedDirectory, 'index.md'),'utf8'), 'previous good output');
        assert.equal(fs.readFileSync(output,'utf8'), 'replacement directory output');
        assert.equal(fs.readFileSync(replacement,'utf8'), 'replacement directory stage');
      } else {
        assert.equal(fs.readFileSync(output,'utf8'), 'previous good output');
        if (type === 'stage-symlink') assert.equal(fs.readlinkSync(replacement), outside);
        else assert.equal(fs.readFileSync(replacement,'utf8'), 'replacement stage');
      }
    } finally {
      fs.promises.open = originalOpen;
      fs.rmSync(base, { recursive:true, force:true });
    }
  });
}

test('catalog replaced after open is rejected without publishing old descriptor bytes', () => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-catalog-identity-')));
  try {
    fs.mkdirSync(path.join(temp, 'templates'));
    fs.mkdirSync(path.join(temp, 'docs'));
    const catalog = path.join(temp, 'templates/templates.json');
    const output = path.join(temp, 'docs/index.md');
    const data = JSON.stringify({ totalTemplates: 0, statistics: { recentlyUpdated: 0, byTags: {}, byMethodology: {}, byComplexity: {} }, templates: [] });
    fs.writeFileSync(catalog, data);
    fs.writeFileSync(output, 'previous index');
    const hook = path.join(temp, 'replace.cjs');
    fs.writeFileSync(hook, `const fs = require('fs');
const read = fs.readSync; let replaced = false;
fs.readSync = function (...args) {
  const result = read.apply(this,args);
  if (!replaced && fs.fstatSync(args[0]).size === ${Buffer.byteLength(data)}) {
    replaced = true;
    fs.renameSync(${JSON.stringify(catalog)}, ${JSON.stringify(catalog + '.old')});
    fs.writeFileSync(${JSON.stringify(catalog)}, 'replacement catalog');
  }
  return result;
};`);
    const r = spawnSync(process.execPath, ['--require', hook, cli], {cwd:temp, encoding:'utf8'});
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /catalog changed during read/);
    assert.equal(fs.readFileSync(output,'utf8'), 'previous index');
    assert.equal(fs.readFileSync(catalog,'utf8'), 'replacement catalog');
  } finally {
    fs.rmSync(temp, {recursive:true, force:true});
  }
});

test('generated output rejects ambiguous cross-platform leaves without modifying existing output', async () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-leaf-contract-')));
  const output = path.join(directory, 'safe.md');
  try {
    fs.writeFileSync(output, 'prior');
    const { replaceGeneratedFile } = await import('../scripts/generate-docs.js');
    for (const name of ['safe.md:stream', 'CON.md', 'aux.json', 'name. ', 'file?.md', 'file*.md']) {
      await assert.rejects(() => replaceGeneratedFile(directory, name, 'denied'), /Invalid generated output filename/);
    }
    assert.deepEqual(fs.readdirSync(directory), ['safe.md']);
    assert.equal(fs.readFileSync(output,'utf8'), 'prior');
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});

test('unfinished stage is owner-only and published output preserves intended permissions', {skip: process.platform === 'win32'}, async () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-private-stage-')));
  const output = path.join(directory,'index.md');
  const originalOpen = fs.promises.open;
  try {
    fs.writeFileSync(output,'prior', {mode:0o664});
    fs.chmodSync(output,0o664);
    const { replaceGeneratedFile } = await import('../scripts/generate-docs.js');
    let stageMode;
    fs.promises.open = async function(...args) {
      const handle = await originalOpen.apply(this,args);
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async function(...writeArgs) {
        stageMode = (await handle.stat()).mode & 0o777;
        return write(...writeArgs);
      };
      return handle;
    };
    await replaceGeneratedFile(directory,'index.md','new data');
    assert.equal(stageMode & 0o077, 0);
    assert.equal(fs.statSync(output).mode & 0o777, 0o664);
    assert.equal(fs.readFileSync(output,'utf8'),'new data');
  } finally {
    fs.promises.open = originalOpen;
    fs.rmSync(directory,{recursive:true,force:true});
  }
});

test('multi-output publisher retains the original directory identity between writes', async () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-publisher-identity-')));
  const directory = path.join(base, 'docs');
  const saved = path.join(base, 'saved');
  try {
    fs.mkdirSync(directory);
    const { createGeneratedFilePublisher } = await import('../scripts/generate-docs.js');
    const publish = createGeneratedFilePublisher(directory);
    await publish('first.md','first');
    fs.renameSync(directory,saved);
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory,'second.md'),'unrelated');
    await assert.rejects(() => publish('second.md','second'), /directory changed/);
    assert.equal(fs.readFileSync(path.join(directory,'second.md'),'utf8'),'unrelated');
    assert.deepEqual(fs.readdirSync(saved),['first.md']);
  } finally { fs.rmSync(base,{recursive:true,force:true}); }
});
