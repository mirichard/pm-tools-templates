const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readCommandText, readCommandJSON, deriveSiblingName, distinctOutputPath } = require('../src/command-io');

const groups = [
  ['selected inputs retain ordinary absolute/relative paths and BOM JSON', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'requirements-command-'));
    try {
      const file = path.join(root, 'ordinary.json');
      fs.writeFileSync(file, '\uFEFF{"name":"Example","steps":[]}');
      assert.equal(readCommandText(file), '\uFEFF{"name":"Example","steps":[]}');
      assert.deepEqual(readCommandJSON(path.relative(process.cwd(), file)), { name: 'Example', steps: [] });
      fs.writeFileSync(file, 'not json');
      assert.throws(() => readCommandJSON(file), SyntaxError);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }],
  ['selected inputs reject oversized, missing, directory and linked files', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'requirements-command-'));
    try {
      const file = path.join(root, 'oversized.txt');
      fs.writeFileSync(file, Buffer.alloc(2_000_001, 65));
      assert.throws(() => readCommandText(file), /bounded|size/);
      assert.throws(() => readCommandText(root), /bounded|regular/);
      assert.throws(() => readCommandText(path.join(root, 'missing')));
      for (const invalid of [null, undefined, '', 1, 'not\0valid']) assert.throws(() => readCommandText(invalid), /local input/);
      fs.symlinkSync(file, path.join(root, 'linked'));
      assert.throws(() => readCommandText(path.join(root, 'linked')));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }],
  ['default extension derivation preserves nonstandard input names and separates dual outputs', async () => {
    for (const [file, suffix, replacement, expected] of [
      ['requirements.md', '.md', '-structured.json', 'requirements-structured.json'],
      ['requirements.txt', '.md', '-structured.json', 'requirements.txt-structured.json'],
      ['draft.json', '-structured.json', '-ucs.json', 'draft.json-ucs.json'],
      ['draft-ucs.json', '-ucs.json', '-tests.json', 'draft-tests.json'],
      ['report', '.md', '.json', 'report.json'],
      ['report.json', '.md', '.json', 'report.json.json'],
      ['x-tests.json', '-tests.json', '.feature', 'x.feature'],
      ['x.json', '-tests.json', '.feature', 'x.json.feature'],
    ]) assert.equal(deriveSiblingName(file, suffix, replacement), expected);
    assert.throws(() => distinctOutputPath('./input.json', path.resolve('input.json')), /must not replace/);
    assert.throws(() => distinctOutputPath('second.json', 'first.json', './second.json'), /must not replace/);
    assert.equal(distinctOutputPath('out.json', 'source.json'), path.resolve('out.json'));
  }],
];

module.exports = async runner => {
  for (const [name, fn] of groups) await runner.test(name, async () => { await fn(); return true; });
  // Full hosted integration: exercise the real registered commands without
  // an LLM call. The unusual source filename previously got overwritten.
  await runner.test('generate-tests preserves a nonstandard source filename and rejects same-output input', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'requirements-command-cli-'));
    try {
      const cli = path.resolve(__dirname, '../src/index.js');
      const input = path.join(root, 'source.json');
      const text = JSON.stringify({ useCaseId: 'UC-01', intent: 'Review item', role: 'User',
        basicFlow: { steps: [{ stepId: '1', actor: 'User', action: 'reviews', businessObject: 'Item' }] },
        alternativeFlows: [], exceptionFlows: [] });
      fs.writeFileSync(input, text);
      const run = args => require('node:child_process').spawnSync(process.execPath, [cli, ...args], {
        encoding: 'utf8', timeout: 15000, cwd: root,
      });
      const normal = run(['generate-tests', input]);
      assert.equal(normal.status, 0, normal.stderr);
      assert.equal(fs.readFileSync(input, 'utf8'), text);
      assert.ok(Array.isArray(JSON.parse(fs.readFileSync(input + '-tests.json', 'utf8'))));
      const conflict = run(['generate-tests', input, '--output', input]);
      assert.notEqual(conflict.status, 0);
      assert.match(conflict.stderr, /must not replace/);
      assert.equal(fs.readFileSync(input, 'utf8'), text);
      return true;
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
};
if (require.main === module) for (const [name, fn] of groups) require('node:test').test(name, fn);
