import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const type of ['ordinary', 'leaf-symlink', 'hardlink', 'parent-symlink']) {
  test('changelog generator: ' + type, async t => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'changelog-output-')));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const repo = path.join(temp, 'repo');
    fs.mkdirSync(path.join(repo, 'scripts/lib'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'templates'));
    fs.mkdirSync(path.join(repo, 'tools/template-generator-cli/src'), { recursive: true });
    for (const file of ['scripts/generate-changelogs.mjs', 'scripts/lib/site-template-catalog.mjs', 'scripts/generate-docs.js', 'tools/template-generator-cli/src/safe-project-files.js']) {
      fs.copyFileSync(path.join(source, file), path.join(repo, file));
    }
    fs.writeFileSync(path.join(repo, 'templates/example.md'), '# Example');
    fs.writeFileSync(path.join(repo, 'templates/templates.json'), JSON.stringify({ templates: [{ path: 'templates/example.md' }] }));
    const outside = path.join(temp, 'outside');
    fs.mkdirSync(outside);
    const protectedFile = path.join(outside, 'example.json');
    fs.writeFileSync(protectedFile, 'synthetic original bytes');
    const outputDirectory = path.join(repo, 'output', 'changelog');
    if (type === 'parent-symlink') {
      fs.symlinkSync(outside, path.join(repo, 'output'), 'dir');
    } else {
      fs.mkdirSync(outputDirectory, { recursive: true });
      if (type === 'leaf-symlink') fs.symlinkSync(protectedFile, path.join(outputDirectory, 'example.json'));
      if (type === 'hardlink') fs.linkSync(protectedFile, path.join(outputDirectory, 'example.json'));
    }
    const { generateChangelogs } = await import(pathToFileURL(path.join(repo,'scripts/generate-changelogs.mjs')).href);
    const generate = () => generateChangelogs({ outputDirectory, history: () => [] });
    if (type === 'ordinary') {
      await generate();
      await generate();
      assert.equal(JSON.parse(fs.readFileSync(path.join(outputDirectory,'example.json'),'utf8')).filePath, 'templates/example.md');
      assert.deepEqual(fs.readdirSync(outputDirectory), ['example.json']);
    } else {
      await assert.rejects(generate);
      assert.deepEqual(fs.readdirSync(outside), ['example.json']);
      assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'synthetic original bytes');
    }
  });
}
