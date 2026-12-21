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
