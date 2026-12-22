import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/template-selector.mjs', import.meta.url));
for (const scenario of ['ordinary', 'escape', 'leaf-link', 'parent-link', 'hardlink', 'catalog-link', 'existing-output', 'output-link', 'output-dir-link']) {
  test(`selector ${scenario} preserves the selected-file boundary`, () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'selector-security-')));
    try {
      const root = path.join(temp, 'repo');
      const outside = path.join(temp, 'outside');
      const dest = path.join(root, 'out');
      fs.mkdirSync(path.join(root, 'templates'), { recursive: true });
      fs.mkdirSync(outside);
      const privateFile = path.join(outside, 'example.md');
      fs.writeFileSync(privateFile, 'outside fixture');
      fs.writeFileSync(path.join(root, 'templates/example.md'), '# Template');
      let selected = 'templates/example.md';
      if (scenario === 'escape') selected = '../outside/example.md';
      if (scenario === 'leaf-link' || scenario === 'hardlink') {
        selected = 'templates/linked.md';
        (scenario === 'leaf-link' ? fs.symlinkSync : fs.linkSync)(privateFile, path.join(root, selected));
      }
      if (scenario === 'parent-link') {
        fs.symlinkSync(outside, path.join(root, 'templates/linked'), 'dir');
        selected = 'templates/linked/example.md';
      }
      const catalog = JSON.stringify({ templates: [{ title: 'Example', path: selected }] });
      const index = path.join(root, 'templates/templates.json');
      if (scenario === 'catalog-link') {
        fs.writeFileSync(path.join(outside, 'catalog.json'), catalog);
        fs.symlinkSync(path.join(outside, 'catalog.json'), index);
      } else fs.writeFileSync(index, catalog);
      if (scenario === 'output-dir-link') fs.symlinkSync(outside, dest, 'dir');
      else fs.mkdirSync(dest);
      if (scenario === 'existing-output') fs.writeFileSync(path.join(dest, 'example.md'), 'keep existing');
      if (scenario === 'output-link') fs.symlinkSync(privateFile, path.join(dest, 'example.md'));
      const result = spawnSync(process.execPath, [cli, '--copy', '--title=Example', '--dest='+dest, '--inject=owner=Example'], { cwd: root, encoding: 'utf8' });
      if (scenario === 'ordinary') {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(fs.readFileSync(path.join(dest, 'example.md'), 'utf8'), '---\nowner: Example\n---\n\n# Template');
        const list = spawnSync(process.execPath,[cli,'--list'],{cwd:root,encoding:'utf8'});
        assert.equal(list.status,0); assert.match(list.stdout,/Example/);
      } else assert.notEqual(result.status, 0, result.stdout);
      assert.equal(fs.readFileSync(privateFile, 'utf8'), 'outside fixture');
      if (scenario === 'existing-output') assert.equal(fs.readFileSync(path.join(dest, 'example.md'), 'utf8'), 'keep existing');
      if (!['ordinary','output-link','output-dir-link','existing-output'].includes(scenario)) assert.deepEqual(fs.readdirSync(dest), []);
    } finally { fs.rmSync(temp, {recursive:true,force:true}); }
  });
}

test('selector creates missing ordinary nested directories but not through a redirected ancestor', () => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'selector-nested-')));
  try {
    const repo = path.join(temp, 'repo');
    const outside = path.join(temp, 'outside');
    fs.mkdirSync(path.join(repo, 'templates'), { recursive: true });
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(repo, 'templates/example.md'), '# Template');
    fs.writeFileSync(path.join(repo, 'templates/templates.json'), JSON.stringify({
      templates: [{ title: 'Example', path: 'templates/example.md' }]
    }));
    const run = dest => spawnSync(process.execPath, [cli, '--copy', '--title=Example', '--dest='+dest], { cwd: repo, encoding: 'utf8' });
    const ordinary = path.join(repo, 'nested', 'new');
    assert.equal(run(ordinary).status, 0);
    assert.equal(fs.readFileSync(path.join(ordinary, 'example.md'), 'utf8'), '# Template');
    if (process.platform !== 'win32') {
      fs.symlinkSync(outside, path.join(repo, 'redirect'), 'dir');
      const redirected = path.join(repo, 'redirect', 'new', 'deeper');
      assert.notEqual(run(redirected).status, 0);
      assert.deepEqual(fs.readdirSync(outside), []);
    }
  } finally { fs.rmSync(temp, {recursive:true,force:true}); }
});
