// Build-time generator for the v2.5 unified search index (#1559 approved scope,
// #1560 implementation). Produces a small metadata file, hash-sharded postings
// and per-document snippet text so the browser never loads a monolithic index.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadSiteTemplates } from './site-template-catalog.mjs';
import {
  FIELD_WEIGHTS, GUIDED_TEMPLATES, GUIDE_SOURCE_PREFIX, PHRASE_BONUS, SEARCH_FORMAT_VERSION,
  SHARD_COUNT, SITE_BASE, adjacentPairs, isSafeResultHref, shardOf, tokenize
} from './site-search-core.mjs';

export const GUIDE_ALLOWLIST = /^(?:quick-start-kits\/.+|domains\/[^/]+\/README|README|docs\/README|docs\/getting-started\/(?:README|methodology-selector|progressive-complexity|template-selector)|docs\/for-users\/template-customization|docs\/methodology-guides\/methodology-comparison|docs\/domain-navigation-and-legacy-paths)\.md$/;
const EXCLUDED_PATH = /(?:^|\/)(?:archive|archives|research|backlog|historical|dist|node_modules|coverage)(?:\/|$)/i;
const POINTER = /Navigation only|Canonical location:?\*{0,2}\s*\[/i;

const sha256 = value => createHash('sha256').update(value).digest('hex');
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();

function sourceRevision(root) {
  const revision = process.env.SEARCH_SOURCE_REVISION || process.env.GITHUB_SHA || git(root, 'rev-parse', 'HEAD');
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error(`Invalid search source revision: ${revision}`);
  return revision;
}

/** Plain text for indexing and snippets; output is never rendered as HTML. */
export function markdownToText(markdown) {
  return String(markdown)
    .replace(/\x3C!--[\s\S]*?-->/g, ' ') // \x3C is '<'; avoids an HTML-like comment token in parsers
    .replace(/^---\n[\s\S]*?\n---\n/, ' ')
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[|*_`~]+/g, ' ')
    .replace(/^[\s:-]+$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Approved v2.5 searchable corpus: canonical catalog entries plus allowlisted guides. */
export function buildSearchManifest(root) {
  const revision = sourceRevision(root);
  const tracked = git(root, 'ls-files', '-z').split('\0').filter(Boolean);
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'templates/templates.json'), 'utf8')).templates;
  const aliases = new Set(catalog.flatMap(entry => entry.alternate_paths || []));
  const sources = [];
  const seen = new Set();
  const add = source => {
    for (const key of [source.id, source.path, source.href]) {
      if (seen.has(key)) throw new Error(`Duplicate search source: ${key}`);
      seen.add(key);
    }
    if (!isSafeResultHref(source.href)) throw new Error(`Unsafe search destination: ${source.href}`);
    sources.push(source);
  };
  for (const template of loadSiteTemplates(root)) {
    add({
      kind: 'template', id: template.id, path: template.path, title: template.title,
      description: template.description, tags: template.tags, methodology: template.methodology,
      href: `${SITE_BASE}/templates/${template.id}/`, content: template.content,
      ...(GUIDED_TEMPLATES[template.id] ? { guided: GUIDED_TEMPLATES[template.id] } : {})
    });
  }
  const resolvedRoot = fs.realpathSync(root) + path.sep;
  for (const file of tracked.sort()) {
    if (!GUIDE_ALLOWLIST.test(file) || EXCLUDED_PATH.test(file) || aliases.has(file) || seen.has(file)) continue;
    if (!fs.realpathSync(path.join(root, file)).startsWith(resolvedRoot)) throw new Error(`Guide escapes repository: ${file}`);
    const content = fs.readFileSync(path.join(root, file), 'utf8');
    if (POINTER.test(content.slice(0, 900))) continue;
    const heading = content.match(/^#\s+(.+)/m)?.[1];
    add({
      kind: 'guide', id: `guide:${file}`, path: file,
      title: heading ? markdownToText(heading) : file, description: '', tags: [], methodology: 'universal',
      href: `${GUIDE_SOURCE_PREFIX}${revision}/${file.split('/').map(encodeURIComponent).join('/')}`, content
    });
  }
  sources.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { revision, sources };
}

/** Generate all static index files: { files: Map<relativePath, string>, meta }. */
export function buildSearchIndex(root) {
  const { revision, sources } = buildSearchManifest(root);
  // Maps keep attacker-controlled terms such as `__proto__` from reaching object prototypes.
  const shards = Array.from({ length: SHARD_COUNT }, () => new Map());
  const content = [];
  const post = (key, doc, weight) => {
    const shard = shards[shardOf(key)];
    let list = shard.get(key);
    if (!list) shard.set(key, (list = []));
    if (list.length && list[list.length - 2] === doc) list[list.length - 1] = Math.max(list[list.length - 1], weight);
    else list.push(doc, weight);
  };
  sources.forEach((source, doc) => {
    const text = markdownToText(source.content);
    content.push(text);
    const fields = [
      ['body', tokenize(text)], ['description', tokenize(source.description)],
      ['tags', tokenize(source.tags.join(' '))], ['title', tokenize(source.title)]
    ];
    const terms = new Map();
    const pairs = new Map();
    for (const [field, tokens] of fields) {
      for (const token of tokens) terms.set(token, Math.max(terms.get(token) || 0, FIELD_WEIGHTS[field]));
      for (const pair of adjacentPairs(tokens)) pairs.set(pair, Math.max(pairs.get(pair) || 0, FIELD_WEIGHTS[field] * PHRASE_BONUS));
    }
    for (const [term, weight] of terms) post(term, doc, weight);
    for (const [pair, weight] of pairs) post(pair, doc, weight);
  });
  const docs = sources.map(({ kind, id, path: file, title, description, tags, methodology, href, guided }) => ({
    kind, id, path: file, title, description, tags, methodology, href, ...(guided ? { guided } : {})
  }));
  const body = new Map();
  shards.forEach((shard, i) => body.set(`p${i}.json`, JSON.stringify(Object.fromEntries(shard))));
  content.forEach((text, i) => body.set(`c${i}.json`, JSON.stringify(text)));
  const version = sha256(JSON.stringify([SEARCH_FORMAT_VERSION, revision, docs, [...body]])).slice(0, 16);
  const meta = { format: SEARCH_FORMAT_VERSION, version, revision, shardCount: SHARD_COUNT, docs };
  const files = new Map([['meta.json', JSON.stringify(meta)]]);
  for (const [name, data] of body) files.set(`${version}/${name}`, data);
  return { meta, files, content };
}

let cached;
export function getSearchIndex(root) {
  cached ||= buildSearchIndex(root);
  return cached;
}
