import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import TemplateValidator from '../.github/scripts/validate-template.js';

for (const type of ['ordinary','leaf-symlink','hardlink','parent-symlink','directory','oversized']) {
  test('template validator protects selected input: ' + type, async t => {
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'validator-boundary-')));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const selected = path.join(tmp,'template.md');
    const real = path.join(tmp,'fixture.md');
    fs.writeFileSync(real, '# Example template\n\n## Purpose\n\nGuidance for a synthetic example.\n');
    if (type === 'ordinary') fs.copyFileSync(real, selected);
    if (type === 'leaf-symlink') fs.symlinkSync(real, selected);
    if (type === 'hardlink') fs.linkSync(real, selected);
    if (type === 'parent-symlink') {
      fs.mkdirSync(path.join(tmp,'real'));
      fs.copyFileSync(real,path.join(tmp,'real','template.md'));
      fs.symlinkSync(path.join(tmp,'real'),path.join(tmp,'redirect'),'dir');
    }
    if (type === 'directory') fs.mkdirSync(selected);
    if (type === 'oversized') {
      fs.closeSync(fs.openSync(selected,'wx'));
      fs.truncateSync(selected,4*1024*1024+1);
    }
    const result = await new TemplateValidator().validateTemplate(type === 'parent-symlink' ? path.join(tmp,'redirect','template.md') : selected);
    if (type === 'ordinary') {
      assert.ok(result.passed.some(x => x.includes('File format: Markdown')));
      assert.equal(result.errors.some(x => x.includes('Validation error:')), false);
    } else {
      assert.ok(result.errors.some(x => x.includes('Validation error:')), JSON.stringify(result));
      assert.equal(result.passed.length,0);
    }
  });
}
