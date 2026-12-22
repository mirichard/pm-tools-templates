const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../package.json');
const root = path.resolve(__dirname, '..');

// Fail closed when adding shell syntax or executables outside the supported set.
function validate(pkg) {
  function local(file) {
    assert.match(file, /^(?:\.\/)?(?:src|tests)\/[\w.-]+\.js$/);
    assert.ok(fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile(), 'missing file ' + file);
  }
  local(pkg.main);
  Object.values(pkg.bin).forEach(local);
  const visiting = new Set();
  function check(name) {
    assert.ok(Object.hasOwn(pkg.scripts, name), 'missing script ' + name);
    assert.ok(!visiting.has(name), 'recursive script ' + name);
    visiting.add(name);
    for (const cmd of pkg.scripts[name].split(' && ')) {
      const node = /^node (\S+)(?: --quick)?$/.exec(cmd);
      const npm = /^npm (?:run )?([\w:-]+)$/.exec(cmd);
      if (node) local(node[1]);
      else if (npm) check(npm[1]);
      else assert.match(cmd, /^echo '[\w !]+'$/, 'unsupported command');
    }
    visiting.delete(name);
  }
  Object.keys(pkg.scripts).forEach(check);
}
validate(manifest);
for (const [cmd, reason] of [
  ['node src/missing.js', /missing file/],
  ['npm run missing', /missing script/],
  ['npm run fixture', /recursive script/],
  ['missing-tool', /unsupported command/]
]) {
  assert.throws(() => validate({...manifest, scripts: {...manifest.scripts, fixture: cmd}}), reason);
}
