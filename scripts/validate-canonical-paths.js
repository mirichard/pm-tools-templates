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
const { readCatalog } = require('./generate-docs.js');

const STRICT = process.argv.includes('--strict');
const root = fs.realpathSync(process.cwd());

function loadCatalog() {
  try {
    return readCatalog(root);
  } catch (e) {
    console.error('Failed to read templates/templates.json:', e.message);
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
  const db = loadCatalog();
  const list = Array.isArray(db) ? db : db?.templates;
  if (!Array.isArray(list)) {
    console.error('Invalid catalog format: expected a list or object with a templates array');
    process.exit(1);
  }
  const errors = [];
  const warnings = [];

  for (const t of list) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      errors.push('[ERROR] Invalid template record: expected an object');
      continue;
    }
    const id = [t.title, t.name, t.path].find(value => typeof value === 'string' && value) || 'unknown';
    // An omitted optional field is different from an explicitly malformed one.
    for (const field of ['canonical_path', 'path']) {
      if (Object.hasOwn(t, field) && (typeof t[field] !== 'string' || !t[field])) {
        errors.push(`[ERROR] ${id}: ${field} must be a non-empty string when present`);
      }
    }
    if (Object.hasOwn(t, 'alternate_paths') && !Array.isArray(t.alternate_paths)) {
      errors.push(`[ERROR] ${id}: alternate_paths must be an array when present`);
    }
    const canonical = typeof t.canonical_path === 'string' && t.canonical_path ? t.canonical_path : null;
    const declared = typeof t.path === 'string' && t.path ? t.path : null;
    const alt = Array.isArray(t.alternate_paths) ? t.alternate_paths : [];
    const primaryPath = canonical || declared;

    if (!primaryPath) {
      warnings.push(`[WARN] ${id}: no path nor canonical_path`);
    }

    if (canonical) {
      if (!safeFile(canonical)) {
        errors.push(`[ERROR] ${id}: canonical_path missing or unsafe: ${canonical}`);
      }
      // If both path and canonical_path present but differ, warn
      if (declared && declared !== canonical) {
        warnings.push(`[WARN] ${id}: path differs from canonical_path (path=${declared}, canonical=${canonical})`);
        if (fileStatus(declared) === 'unsafe') errors.push(`[ERROR] ${id}: declared path unsafe: ${declared}`);
      }
    } else if (primaryPath && !safeFile(primaryPath)) {
      errors.push(`[ERROR] ${id}: path missing or unsafe: ${primaryPath}`);
    }

    for (const a of alt) {
      if (typeof a !== 'string' || !a) {
        errors.push(`[ERROR] ${id}: alternate_paths entries must be non-empty strings`);
        continue;
      }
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

