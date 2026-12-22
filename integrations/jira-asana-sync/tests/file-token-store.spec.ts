import { test } from 'vitest';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { FileTokenStore } from '../src/auth/store/file';

const token = { provider: 'jira' as const, accessToken: 'synthetic-test-only' };
const encryptionKey = Buffer.alloc(32, 7).toString('base64');
const filename = createHash('sha256').update('fixture').digest('hex') + '.json';

test('encrypted tokens round-trip, replace, and delete without storing plaintext', async () => {
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-test-'));
  try {
    const root = join(tmp, 'store');
    const store = new FileTokenStore(root, encryptionKey);
    assert.equal(await store.load('fixture'), null);
    await store.save('fixture', token);
    assert.deepEqual(await store.load('fixture'), token);
    assert.ok(!(await fs.readFile(join(root, filename), 'utf8')).includes(token.accessToken));
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(root)).mode & 0o077, 0);
      assert.equal((await fs.stat(join(root, filename))).mode & 0o077, 0);
    }
    const next = { ...token, accessToken: 'replacement-test-only' };
    await store.save('fixture', next);
    assert.deepEqual(await store.load('fixture'), next);
    await store.delete('fixture');
    await store.delete('fixture');
    assert.equal(await store.load('fixture'), null);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('linked credential files cannot redirect saves or loads', async () => {
  if (process.platform === 'win32') return;
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-test-'));
  try {
    const root = join(tmp, 'store');
    const outside = join(tmp, 'outside.json');
    await fs.mkdir(root, { mode: 0o700 });
    await fs.writeFile(outside, 'outside sentinel', { mode: 0o600 });
    const store = new FileTokenStore(root, encryptionKey);
    for (const link of [fs.symlink, fs.link]) {
      await link(outside, join(root, filename));
      await assert.rejects(store.save('fixture', token));
      assert.equal(await fs.readFile(outside, 'utf8'), 'outside sentinel');
      await assert.rejects(store.load('fixture'));
      await assert.rejects(store.delete('fixture'));
      await fs.unlink(join(root, filename));
    }
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('linked store roots cannot redirect credential operations', async () => {
  if (process.platform === 'win32') return;
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-test-'));
  try {
    const outside = join(tmp, 'outside');
    const root = join(tmp, 'store');
    await fs.mkdir(outside, { mode: 0o700 });
    await fs.symlink(outside, root);
    const store = new FileTokenStore(root, encryptionKey);
    await assert.rejects(store.save('fixture', token));
    await assert.rejects(store.load('fixture'));
    await assert.rejects(store.delete('fixture'));
    assert.deepEqual(await fs.readdir(outside), []);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('invalid keys and a group-writable credential directory are refused', async () => {
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-test-'));
  try {
    const root = join(tmp, 'store');
    const store = new FileTokenStore(root, encryptionKey);
    await assert.rejects(store.save('../outside', token));
    if (process.platform !== 'win32') {
      await fs.mkdir(root, { mode: 0o700 });
      await fs.chmod(root, 0o775);
      await assert.rejects(store.save('fixture', token));
      assert.deepEqual(await fs.readdir(root), []);
    }
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('an overly permissive credential record is not read or overwritten', async () => {
  if (process.platform === 'win32') return;
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-mode-'));
  try {
    const store = new FileTokenStore(tmp, encryptionKey);
    await store.save('fixture', token);
    const file = join(tmp, filename);
    const original = await fs.readFile(file, 'utf8');
    await fs.chmod(file, 0o644);
    await assert.rejects(store.load('fixture'), /Unsafe token-store file/);
    await assert.rejects(store.save('fixture', token), /Unsafe token-store file/);
    assert.equal(await fs.readFile(file, 'utf8'), original);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('oversized credential writes preserve the previous record and oversized reads are rejected', async () => {
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-size-'));
  try {
    const store = new FileTokenStore(tmp, encryptionKey);
    await store.save('fixture', token);
    await assert.rejects(store.save('fixture', {...token, accessToken:'x'.repeat(512_001)}), /supported size/);
    assert.deepEqual(await store.load('fixture'), token);
    await fs.writeFile(join(tmp, filename), Buffer.alloc(1_000_001,65), {mode:0o600});
    await assert.rejects(store.load('fixture'), /supported size/);
    assert.equal((await fs.stat(join(tmp,filename))).size,1_000_001);
  } finally { await fs.rm(tmp,{recursive:true,force:true}); }
});

test('a shared-writable ancestor cannot redirect an otherwise private token store', async () => {
  if (process.platform === 'win32') return;
  const tmp = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'token-parent-'));
  try {
    const parent = join(tmp, 'shared');
    const root = join(parent, 'private');
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const store = new FileTokenStore(root, encryptionKey);
    await store.save('fixture', token);
    await fs.chmod(parent, 0o777);
    const original = await fs.readFile(join(root, filename), 'utf8');
    await assert.rejects(store.save('fixture', {...token, accessToken: 'must-not-write'}), /Unsafe token-store directory permissions/);
    await assert.rejects(store.load('fixture'), /Unsafe token-store directory permissions/);
    await assert.rejects(store.delete('fixture'), /Unsafe token-store directory permissions/);
    assert.equal(await fs.readFile(join(root, filename), 'utf8'), original);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});
