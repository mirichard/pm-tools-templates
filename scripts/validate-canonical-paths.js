#!/usr/bin/env node
/*
Validates canonical_path and alternate_paths in templates/templates.json.
- Ensures canonical_path exists on disk when present
- Ensures each alternate path exists
- Warns when path differs from canonical_path
- Optionally can print a summary for TEMPLATE_INDEX.md maintenance

Usage:
  node scripts/validate-canonical-paths.js [--strict]

Exit codes:
  0 = ok
  1 = validation errors
*/
const fs = require('fs');
const path = require('path');

const STRICT = process.argv.includes('--strict');
const root = fs.realpathSync(process.cwd());

function loadJson(file) {
  try {
    if (!safeFile('templates/templates.json')) throw new Error('Unsafe catalog');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    try {
      const opened = fs.fstatSync(fd);
      const current = fs.lstatSync(file);
      if (!safeFile('templates/templates.json') || !opened.isFile() || opened.nlink !== 1
          || opened.dev !== current.dev || opened.ino !== current.ino) throw new Error('Unsafe opened catalog');
      return JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally { fs.closeSync(fd); }
  } catch (e) {
    console.error(`Failed to read ${file}:`, e.message);
    process.exit(1);
  }
}

function fileStatus(relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\0') || relative.includes('\\')
      || path.isAbsolute(relative) || path.win32.isAbsolute(relative) || /^[A-Za-z]:/.test(relative)
      || relative.split('/').includes('..')) return 'unsafe';
  const absolute = path.resolve(root, relative);
  const child = path.relative(root, absolute);
  if (!child || child === '..' || child.startsWith('..' + path.sep) || path.isAbsolute(child)) return 'unsafe';
  try {
    const entry = fs.lstatSync(absolute);
    return entry.isFile() && entry.nlink === 1 && fs.realpathSync(absolute) === absolute ? 'safe' : 'unsafe';
  } catch (error) { return error.code === 'ENOENT' ? 'missing' : 'unsafe'; }
}

function safeFile(relative) { return fileStatus(relative) === 'safe'; }

function main() {
  const jsonPath = path.join(root, 'templates/templates.json');
  if (!safeFile('templates/templates.json')) {
    console.error('templates/templates.json not found');
    process.exit(1);
  }
  const db = loadJson(jsonPath);
  const list = Array.isArray(db) ? db : (db.templates || []);
  const errors = [];
  const warnings = [];

  for (const t of list) {
    const id = t.title || t.name || t.path || 'unknown';
    const canonical = t.canonical_path || null;
    const alt = Array.isArray(t.alternate_paths) ? t.alternate_paths : [];
    const primaryPath = canonical || t.path;

    if (!primaryPath) {
      warnings.push(`[WARN] ${id}: no path nor canonical_path`);
      continue;
    }

    if (canonical) {
      if (!safeFile(canonical)) {
        errors.push(`[ERROR] ${id}: canonical_path missing or unsafe: ${canonical}`);
      }
      // If both path and canonical_path present but differ, warn
      if (t.path && t.path !== canonical) {
        warnings.push(`[WARN] ${id}: path differs from canonical_path (path=${t.path}, canonical=${canonical})`);
        if (fileStatus(t.path) === 'unsafe') errors.push(`[ERROR] ${id}: declared path unsafe: ${t.path}`);
      }
    } else if (!safeFile(primaryPath)) {
      errors.push(`[ERROR] ${id}: path missing or unsafe: ${primaryPath}`);
    }

    for (const a of alt) {
      const status = fileStatus(a);
      if (status === 'missing') warnings.push(`[WARN] ${id}: alternate path not found: ${a}`);
      else if (status !== 'safe') errors.push(`[ERROR] ${id}: alternate path unsafe: ${a}`);
    }
  }

  // Output report
  console.log('Canonical Path Validation Report');
  console.log('================================');
  console.log(`Total entries: ${list.length}`);
  console.log(`Errors: ${errors.length}`);
  console.log(`Warnings: ${warnings.length}`);

  if (errors.length) {
    console.log('\nErrors:');
    errors.forEach(e => console.log(' - ' + e));
  }
  if (warnings.length) {
    console.log('\nWarnings:');
    warnings.forEach(w => console.log(' - ' + w));
  }

  if (STRICT && errors.length) process.exit(1);
  process.exit(0);
}

main();

