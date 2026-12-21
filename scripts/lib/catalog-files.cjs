const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

function catalogPath(root, relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\0') || relative.includes('\\')
      || path.isAbsolute(relative) || path.win32.isAbsolute(relative) || /^[A-Za-z]:/.test(relative)
      || relative.split('/').includes('..')) throw new Error('Unsafe catalog path');
  const file = path.resolve(root, relative);
  const child = path.relative(root, file);
  if (!child || child === '..' || child.startsWith('..' + path.sep) || path.isAbsolute(child)) {
    throw new Error('Catalog path escapes repository');
  }
  return file;
}

function regularFile(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || fs.realpathSync(file) !== file) throw new Error('Unsafe catalog file');
  return stat;
}

function sameFile(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

function readCatalogFile(root, relative) {
  const file = catalogPath(root, relative);
  regularFile(file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || !sameFile(opened, regularFile(file))) {
      throw new Error('Unsafe opened catalog file');
    }
    const text = fs.readFileSync(fd, 'utf8');
    const after = fs.fstatSync(fd);
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || !sameFile(after, regularFile(file))) {
      throw new Error('Catalog file changed during read');
    }
    return { file, stat: after, text };
  } finally { fs.closeSync(fd); }
}

// Only the fixed repository catalog may be regenerated. Stage a new regular file;
// never truncate an existing inode that could be linked or redirected.
function replaceCatalog(root, snapshot, text) {
  const target = catalogPath(root, 'templates/templates.json');
  if (target !== snapshot.file) throw new Error('Unexpected catalog target');
  const directory = path.dirname(target);
  const parent = fs.lstatSync(directory);
  if (!parent.isDirectory() || fs.realpathSync(directory) !== directory) throw new Error('Unsafe catalog directory');
  function checkTarget() {
    const dir = fs.lstatSync(directory);
    const current = regularFile(target);
    if (!dir.isDirectory() || fs.realpathSync(directory) !== directory || !sameFile(parent, dir)
        || !sameFile(snapshot.stat, current) || snapshot.stat.size !== current.size
        || snapshot.stat.mtimeMs !== current.mtimeMs) throw new Error('Catalog changed before replacement');
  }
  checkTarget();
  const temporary = path.join(directory, '.catalog-' + randomBytes(16).toString('hex') + '.tmp');
  let fd;
  let staged = false;
  try {
    fd = fs.openSync(temporary, 'wx', snapshot.stat.mode & 0o777);
    staged = true;
    fs.writeFileSync(fd, text, 'utf8');
    fs.closeSync(fd);
    fd = undefined;
    checkTarget();
    fs.renameSync(temporary, target);
    staged = false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (staged && fs.realpathSync(directory) === directory && sameFile(parent, fs.lstatSync(directory))) {
      fs.unlinkSync(temporary);
    }
  }
}

module.exports = { catalogPath, regularFile, readCatalogFile, replaceCatalog };
