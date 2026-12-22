#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { readRepositoryFile } from './lib/site-template-catalog.mjs';

function loadIndex(root) {
  const raw = readRepositoryFile(root, 'templates/templates.json');
  const data = JSON.parse(raw);
  if (!Array.isArray(data.templates)) throw new Error('Invalid templates.json: missing templates array');
  return data.templates;
}

function parseArgs(argv) {
  const args = Object.create(null);
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const equals = a.indexOf('=');
      const k = equals === -1 ? a : a.slice(0, equals);
      const v = equals === -1 ? undefined : a.slice(equals + 1);
      const key = k.replace(/^--/, '');
      if (typeof v === 'undefined') {
        // flags without equals consume next token if present and not another flag
        if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
          args[key] = argv[++i];
        } else {
          args[key] = true;
        }
      } else {
        args[key] = v;
      }
    }
  }
  return args;
}

function filterTemplates(list, filters) {
  let out = list;
  const q = (filters.search || '').toLowerCase();
  const meth = (filters.methodology || '').toLowerCase();
  const comp = (filters.complexity || '').toLowerCase();
  const tagf = (filters.tags || '').toLowerCase();

  if (q) {
    out = out.filter(t =>
      (t.title || '').toLowerCase().includes(q) ||
      (t.path || '').toLowerCase().includes(q)
    );
  }
  if (meth) {
    out = out.filter(t => (t.methodology || '').toLowerCase() === meth);
  }
  if (comp) {
    out = out.filter(t => (t.complexity || '').toLowerCase() === comp);
  }
  if (tagf) {
    out = out.filter(t => Array.isArray(t.tags) && t.tags.some(tag => String(tag).toLowerCase().includes(tagf)));
  }
  return out;
}

function printList(list, root) {
  if (!list.length) {
    console.log('No templates matched.');
    return;
  }
  for (const t of list) {
    const cols = [
      t.title || '(Untitled)',
      t.methodology || 'universal',
      t.complexity || 'n/a',
      t.updated || 'n/a',
      t.path,
    ];
    console.log(cols.join(' | '));
  }
}

function ensureDir(p) {
  // Walk only the ancestors that do not exist yet. Check the actual existing
  // parent before creating its child, so recursive mkdir cannot create a
  // directory through a redirected ancestor. An actual directory handle
  // verifies its type; realpath must equal the requested absolute path.
  function checkDirectory() {
    if (fs.realpathSync(p) !== p) throw new Error('Unsafe destination directory');
    const directory = fs.opendirSync(p);
    directory.closeSync();
  }
  try { checkDirectory(); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = path.dirname(p);
    if (parent === p) throw error;
    ensureDir(parent);
    try { fs.mkdirSync(p); }
    catch (createError) { if (createError.code !== 'EEXIST') throw createError; }
    checkDirectory();
  }
}

function injectFrontMatter(srcContent, kvPairs) {
  // kvPairs is { key: value }
  if (!kvPairs || Object.keys(kvPairs).length === 0) return srcContent;
  const yamlBlock = Object.entries(kvPairs)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');

  if (srcContent.startsWith('---\n')) {
    // Insert before existing closing ---
    const end = srcContent.indexOf('\n---', 4);
    if (end !== -1) {
      const head = srcContent.slice(0, end);
      const tail = srcContent.slice(end);
      return `${head}\n${yamlBlock}${tail}`;
    }
  }
  // Prepend a new YAML front matter block
  return `---\n${yamlBlock}\n---\n\n${srcContent}`;
}

function parseInjection(str) {
  // format: key=value,key2=value2
  const obj = Object.create(null);
  if (!str) return obj;
  const parts = str.split(',');
  for (const p of parts) {
    const [k, ...rest] = p.split('=');
    if (!k) continue;
    obj[k.trim()] = rest.join('=').trim();
  }
  return obj;
}

function main() {
  const root = fs.realpathSync(process.cwd());
  const args = parseArgs(process.argv);
  const list = loadIndex(root);
  const filtered = filterTemplates(list, args);

  if (args.list || (!args.copy && !args.title)) {
    console.log('Title | Methodology | Complexity | Updated | Path');
    console.log('----- | ----------- | ---------- | ------- | ----');
    return printList(filtered, root);
  }

  // Copy mode: --title="Exact Title" --dest=./out --inject="project_name=Acme,owner=Jane Doe"
  const title = args.title;
  const dest = args.dest || '.';
  if (!title) {
    console.error('Error: --title is required for copy mode');
    process.exit(1);
  }
  const matches = filtered.filter(t => (t.title || '').toLowerCase() === String(title).toLowerCase());
  if (!matches.length) {
    console.error('No template found with title:', title);
    process.exit(2);
  }
  // Prefer canonical path like earlier generator priority
  const ordered = matches.sort((a, b) => {
    // prefer canonical_path if present
    const aPath = a.canonical_path || a.path;
    const bPath = b.canonical_path || b.path;
    const rank = p => (/^templates\//i.test(p) ? 0 : /^role-based-toolkits\//i.test(p) ? 1 : /^project-lifecycle\//i.test(p) ? 2 : /^methodology-frameworks\//i.test(p) ? 3 : 9);
    return rank(aPath) - rank(bPath) || aPath.localeCompare(bPath);
  });
  const choice = ordered[0];
  const selected = choice.canonical_path || choice.path;
  let content;
  try { content = readRepositoryFile(root, selected); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.error('Source file not found:', selected);
    process.exit(3);
  }
  const baseName = path.basename(selected);
  const dstDir = path.resolve(dest);
  ensureDir(dstDir);
  const dstPath = path.join(dstDir, baseName);
  const injectObj = parseInjection(args.inject || '');
  if (Object.keys(injectObj).length) {
    content = injectFrontMatter(content, injectObj);
  }
  // Check the open inode and parent before writing any content. Exclusive
  // creation prevents source clobbering and pre-existing links.
  const parent = fs.lstatSync(dstDir);
  let fd;
  try {
    fd = fs.openSync(dstPath, 'wx');
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(dstPath);
    const directory = fs.lstatSync(dstDir);
    if (!opened.isFile() || !current.isFile() || opened.nlink !== 1 || current.nlink !== 1 ||
        opened.dev !== current.dev || opened.ino !== current.ino ||
        !directory.isDirectory() || directory.dev !== parent.dev || directory.ino !== parent.ino ||
        fs.realpathSync(dstPath) !== dstPath) {
      throw new Error('Unsafe opened destination');
    }
    fs.writeFileSync(fd, content, 'utf8');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('Destination already exists; choose a new output directory');
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  console.log('Copied:', choice.title, '\nFrom:', choice.path, '\nTo  :', dstPath);
}

try { main(); } catch (err) {
  console.error('template-selector error:', err);
  process.exit(1);
}

