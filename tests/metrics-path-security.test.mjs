import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = process.env.METRICS_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const script of ['backend/extract-metrics.js', 'examples/backend-services/extract-metrics.js']) {
    function fixture(t) {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'metrics-test-'));
        t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
        const copy = path.join(tmp, 'repo', script);
        const root = path.dirname(path.dirname(copy));
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        for (const entrypoint of ['backend/extract-metrics.js', 'examples/backend-services/extract-metrics.js']) {
            const destination = path.join(tmp, 'repo', entrypoint);
            fs.mkdirSync(path.dirname(destination), { recursive: true });
            fs.copyFileSync(path.join(source, entrypoint), destination);
        }
        const templates = path.join(root, 'Agile', 'Templates');
        fs.mkdirSync(templates, { recursive: true });
        fs.writeFileSync(path.join(templates, 'valid.md'), '# Valid title\n');
        const outside = path.join(tmp, 'outside');
        fs.mkdirSync(outside);
        fs.writeFileSync(path.join(outside, 'secret.md'), '# Synthetic private marker\n');
        const output = path.join(root, 'public', 'metrics', 'curation-metrics.json');
        return { root, templates, outside, output, run: (preload = []) => spawnSync(process.execPath, [...preload, copy], { encoding: 'utf8', timeout: 5000 }) };
    }
    test(script + ': only regular contained templates enter metrics', t => {
        const { root, templates, outside, output, run } = fixture(t);
        fs.symlinkSync(path.join(outside, 'secret.md'), path.join(templates, 'symlink.md'));
        fs.linkSync(path.join(outside, 'secret.md'), path.join(templates, 'hardlink.md'));
        fs.symlinkSync(outside, path.join(templates, 'linked-directory'), 'dir');
        fs.symlinkSync(outside, path.join(root, 'project-lifecycle'), 'dir');
        const result = run();
        assert.equal(result.status, 0, result.stderr);
        const metrics = JSON.parse(fs.readFileSync(output, 'utf8'));
        assert.deepEqual(metrics.templates.map(x => x.name), ['Valid title']);
        assert.equal(metrics.totals.standard, 1);
        assert.equal(run().status, 0);
    });
    test(script + ': output directory cannot redirect writes', t => {
        const { root, outside, run } = fixture(t);
        fs.symlinkSync(outside, path.join(root, 'public'), 'dir');
        assert.notEqual(run().status, 0);
        assert.deepEqual(fs.readdirSync(outside), ['secret.md']);
    });
    test(script + ': oversized input fails without replacing prior metrics', t => {
        const { templates, output, run } = fixture(t);
        assert.equal(run().status, 0);
        const previous = fs.readFileSync(output);
        fs.writeFileSync(path.join(templates, 'large.md'), Buffer.alloc(2 * 1024 * 1024 + 1, 65));
        const result = run();
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /byte limit/);
        assert.deepEqual(fs.readFileSync(output), previous);
    });
    test(script + ': growth after descriptor checks respects the byte limit', t => {
        const { root, templates, output, run } = fixture(t);
        assert.equal(run().status, 0);
        const previous = fs.readFileSync(output);
        const growing = path.join(templates, 'growing.md');
        fs.writeFileSync(growing, '# Initial title\n');
        const hook = path.join(root, 'grow-fixture.cjs');
        fs.writeFileSync(hook, `const fs = require('node:fs');
const original = fs.promises.open;
let grown = false;
fs.promises.open = async function (...args) {
  const handle = await original.apply(this, args);
  if (args[0] === ${JSON.stringify(growing)}) {
    const read = handle.read.bind(handle);
    handle.read = async function (...parameters) {
      if (!grown) {
        grown = true;
        fs.appendFileSync(${JSON.stringify(growing)}, Buffer.alloc(2 * 1024 * 1024, 65));
      }
      return read(...parameters);
    };
  }
  return handle;
};`);
        const result = run(['--require', hook]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /byte limit/);
        assert.deepEqual(fs.readFileSync(output), previous);
    });
    test(script + ': a limit-sized UTF-8 template retains its heading', t => {
        const { templates, output, run } = fixture(t);
        const title = Buffer.from('# Café metrics\n');
        fs.writeFileSync(path.join(templates, 'limit.md'), Buffer.concat([title, Buffer.alloc(2 * 1024 * 1024 - title.length, 65)]));
        const result = run();
        assert.equal(result.status, 0, result.stderr);
        assert.ok(JSON.parse(fs.readFileSync(output, 'utf8')).templates.some(x => x.name === 'Café metrics'));
    });
    test(script + ': excessive tree depth fails without replacing prior metrics', t => {
        const { templates, output, run } = fixture(t);
        assert.equal(run().status, 0);
        const previous = fs.readFileSync(output);
        fs.mkdirSync(path.join(templates, ...Array(65).fill('d')), { recursive: true });
        const result = run();
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /depth limit/);
        assert.deepEqual(fs.readFileSync(output), previous);
    });
    for (const type of ['symlink', 'hardlink']) test(script + ': output ' + type + ' cannot overwrite external file', t => {
        const { outside, output, run } = fixture(t);
        fs.mkdirSync(path.dirname(output), { recursive: true });
        const target = path.join(outside, 'secret.md');
        if (type === 'symlink') fs.symlinkSync(target, output); else fs.linkSync(target, output);
        assert.notEqual(run().status, 0);
        assert.equal(fs.readFileSync(target, 'utf8'), '# Synthetic private marker\n');
    });
}
