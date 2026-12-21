// Browser-safe search core shared by the Pages build (index generation) and the
// client (query execution). Keep this module free of Node built-ins.

export const SEARCH_FORMAT_VERSION = 1;
export const SHARD_COUNT = 64;
export const FIELD_WEIGHTS = Object.freeze({ body: 1, description: 3, tags: 5, title: 9 });
// A query word pair found adjacent in a field scores as one more term match in that field.
export const PHRASE_BONUS = 1;
// A query that equals a document title (after normalization) outranks partial title matches.
export const EXACT_TITLE_BONUS = 50;
export const MAX_QUERY_LENGTH = 200;
export const MAX_QUERY_TERMS = 12;
export const SITE_BASE = '/pm-tools-templates';
export const GUIDE_SOURCE_PREFIX = 'https://github.com/mirichard/pm-tools-templates/blob/';
// Catalog site ID -> public guided-journey key (#1559/#1561 selection contract v1).
export const GUIDED_TEMPLATES = Object.freeze({ project_charter_template: 'project-charter' });

const WORD = /[\p{L}\p{N}]+/gu;

export function normalizeWord(word) {
  return word.normalize('NFKC').toLowerCase();
}

export function tokenize(text) {
  return (String(text ?? '').normalize('NFKC').toLowerCase().match(WORD) || []);
}

export function pairKey(a, b) {
  return `${a} ${b}`;
}

export function adjacentPairs(tokens) {
  const pairs = new Set();
  for (let i = 1; i < tokens.length; i++) pairs.add(pairKey(tokens[i - 1], tokens[i]));
  return pairs;
}

// Function words in natural-language questions ("how do I start a project charter") are optional:
// they still score and form phrase pairs when present, but a result need not contain them.
export const OPTIONAL_QUERY_WORDS = new Set((
  'a an the and or of to in on for with as at by from into about is are be do does did can could ' +
  'should would will i me my we our you your it its this that these those how what where when which who why ' +
  'start create write make build prepare draft use need want new get find'
).split(' '));

export function parseQuery(query) {
  const tokens = tokenize(String(query ?? '').slice(0, MAX_QUERY_LENGTH)).slice(0, MAX_QUERY_TERMS);
  const terms = [...new Set(tokens)];
  const content = terms.filter(term => !OPTIONAL_QUERY_WORDS.has(term));
  return { terms, required: content.length ? content : terms, pairs: [...adjacentPairs(tokens)], phrase: tokens.join(' ') };
}

// FNV-1a; stable across build and browser.
export function shardOf(key) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % SHARD_COUNT;
}

/**
 * Rank documents. `lookup(key)` returns a flat [docIndex, weight, ...] posting
 * array (or undefined). Every required query term must match (optional question and intent words
 * add score when present); adjacent query pairs that
 * also appear adjacent in the document add their field weight times PHRASE_BONUS;
 * an exact normalized title match adds EXACT_TITLE_BONUS. Ties break on stable ID.
 */
export function rankDocuments({ terms, required = terms, pairs, phrase }, lookup, docs) {
  if (!terms.length) return [];
  const needed = new Set(required);
  const scores = new Map();
  for (const term of terms) {
    const postings = lookup(term);
    if (!Array.isArray(postings) || !postings.length) {
      if (needed.has(term)) return [];
      continue;
    }
    for (let i = 0; i < postings.length; i += 2) {
      const entry = scores.get(postings[i]) || { matched: 0, score: 0 };
      if (needed.has(term)) entry.matched += 1;
      entry.score += postings[i + 1];
      scores.set(postings[i], entry);
    }
  }
  for (const [doc, entry] of scores) if (entry.matched !== needed.size) scores.delete(doc);
  for (const pair of pairs) {
    const postings = lookup(pair);
    if (!Array.isArray(postings)) continue;
    for (let i = 0; i < postings.length; i += 2) {
      const entry = scores.get(postings[i]);
      if (entry) entry.score += postings[i + 1];
    }
  }
  return [...scores]
    .map(([index, { score }]) => {
      const doc = docs[index];
      const exact = phrase && tokenize(doc.title).join(' ') === phrase;
      return { index, score: exact ? score + EXACT_TITLE_BONUS : score, doc };
    })
    .sort((a, b) => b.score - a.score || (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0));
}

/**
 * Plain-text snippet segments around the densest window of query matches.
 * Returns [{ text, match }]; callers must render text nodes, never HTML.
 */
export function makeSnippet(text, terms, { length = 220, lead = 60 } = {}) {
  const source = String(text ?? '');
  const wanted = new Set(terms);
  const hits = [];
  for (const m of source.matchAll(WORD)) {
    const token = normalizeWord(m[0]);
    if (wanted.has(token)) hits.push({ start: m.index, end: m.index + m[0].length, token });
  }
  if (!hits.length) return [];
  let best = 0;
  let bestCount = -1;
  for (let i = 0; i < hits.length; i++) {
    const seen = new Set();
    for (let j = i; j < hits.length && hits[j].end - hits[i].start <= length - lead; j++) seen.add(hits[j].token);
    if (seen.size > bestCount) { best = i; bestCount = seen.size; }
  }
  let start = Math.max(0, hits[best].start - lead);
  if (start > 0) {
    const space = source.lastIndexOf(' ', start);
    start = space > hits[best].start - lead - 20 ? space + 1 : start;
  }
  let end = Math.min(source.length, start + length);
  if (end < source.length) {
    const space = source.lastIndexOf(' ', end);
    if (space > hits[best].end) end = space;
  }
  const segments = [];
  let cursor = start;
  for (const hit of hits) {
    if (hit.start < start || hit.end > end) continue;
    if (hit.start > cursor) segments.push({ text: source.slice(cursor, hit.start), match: false });
    segments.push({ text: source.slice(hit.start, hit.end), match: true });
    cursor = hit.end;
  }
  if (cursor < end) segments.push({ text: source.slice(cursor, end), match: false });
  if (start > 0) segments.unshift({ text: '…', match: false });
  if (end < source.length) segments.push({ text: '…', match: false });
  return segments;
}

export function isSafeResultHref(href) {
  if (typeof href !== 'string' || /[\s"'<>\\]/.test(href)) return false;
  if (href.startsWith(`${SITE_BASE}/templates/`)) return /^\/pm-tools-templates\/templates\/[A-Za-z0-9_-]+\/$/.test(href);
  if (href.startsWith(GUIDE_SOURCE_PREFIX)) {
    const rest = href.slice(GUIDE_SOURCE_PREFIX.length);
    return /^[0-9a-f]{40}\/[A-Za-z0-9._~%\/-]+\.md$/.test(rest) && !rest.includes('..');
  }
  return false;
}
