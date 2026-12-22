import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_PREVIEW_BYTES, readPreviewFile } from '../preview-file.js';

test('preview reads exactly one regular in-repository file and metadata', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-safe-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'template.md');
  fs.writeFileSync(file, 'public template');
  const snapshot = readPreviewFile(file, root);
  assert.equal(snapshot.content.toString(), 'public template');
  assert.equal(snapshot.stat.size, snapshot.content.length);
  assert.equal(readPreviewFile(path.join(root, 'missing.md'), root), null);
  assert.equal(readPreviewFile(root, root), null);
});

test('preview refuses outside paths, leaf and parent symlinks, and hardlinks', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-root-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-outside-'));
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  const secret = path.join(outside, 'fixture.md');
  fs.writeFileSync(secret, 'private fixture data');
  fs.symlinkSync(secret, path.join(root, 'leaf.md'));
  fs.symlinkSync(outside, path.join(root, 'linked-dir'), 'dir');
  fs.linkSync(secret, path.join(root, 'hard.md'));
  for (const file of [secret, path.join(root, 'leaf.md'), path.join(root, 'linked-dir', 'fixture.md'), path.join(root, 'hard.md')]) {
    assert.equal(readPreviewFile(file, root), null);
  }
});

test('preview refuses oversized files before reading and accepts an exact-limit file', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-size-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'template.md');
  fs.writeFileSync(file, Buffer.alloc(MAX_PREVIEW_BYTES, 0x61));
  assert.equal(readPreviewFile(file, root).content.length, MAX_PREVIEW_BYTES);
  fs.truncateSync(file, MAX_PREVIEW_BYTES + 1);
  assert.equal(readPreviewFile(file, root), null);
  fs.truncateSync(file, 0);
  assert.equal(readPreviewFile(file, root).content.length, 0);
});
