import {
  FIELD_WEIGHTS, GUIDE_SOURCE_PREFIX, GUIDED_TEMPLATES, PHRASE_BONUS, SEARCH_FORMAT_VERSION,
  SHARD_COUNT, SITE_BASE, isSafeResultHref, makeSnippet, parseQuery, rankDocuments, shardOf
} from '../../../../scripts/lib/site-search-core.mjs';

export interface SearchDoc {
  kind: 'template' | 'guide';
  id: string;
  path: string;
  title: string;
  description: string;
  tags: string[];
  methodology: string;
  href: string;
  guided?: string;
}

interface SearchMeta {
  version: string;
  docs: SearchDoc[];
}

export interface SnippetSegment { text: string; match: boolean }
export interface SearchHit { doc: SearchDoc; score: number; index: number }
export interface SearchResponse {
  hits: SearchHit[];
  terms: string[];
  snippetFor: (hit: SearchHit, retry?: boolean) => Promise<SnippetSegment[]>;
}

type Postings = Map<string, number[]>;
type Index = {
  meta: SearchMeta;
  shards: Map<number, Promise<Postings>>;
  snippets: Map<number, Promise<string>>;
};
type Generation = { index: Promise<Index>; reload: boolean; inFlight: number };
class SearchRequestError extends Error {
  constructor(readonly status: number) {
    super(`Search index request failed (${status})`);
  }
}
const weights = new Set<number>(Object.values(FIELD_WEIGHTS)
  .flatMap(weight => [weight, weight * PHRASE_BONUS]));
const isString = (value: unknown): value is string => typeof value === 'string';
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function isDoc(value: unknown, revision: string): value is SearchDoc {
  if (!isRecord(value) || !isString(value.id) || !isString(value.path) ||
      !/^[^\\?#]+\.md$/u.test(value.path) ||
      value.path.split('/').some(part => !part || part === '.' || part === '..') ||
      !isString(value.title) || !value.title.trim() || !isString(value.description) ||
      !Array.isArray(value.tags) || !value.tags.every(isString) ||
      !isString(value.methodology) || !value.methodology.trim() ||
      !isString(value.href) || !isSafeResultHref(value.href)) return false;

  if (value.kind === 'template') {
    const guided = Object.hasOwn(GUIDED_TEMPLATES, value.id)
      ? GUIDED_TEMPLATES[value.id as keyof typeof GUIDED_TEMPLATES] : undefined;
    return /^[A-Za-z0-9_-]+$/u.test(value.id) && value.href === `${SITE_BASE}/templates/${value.id}/` &&
      (value.guided === undefined || value.guided === guided);
  }
  return value.kind === 'guide' && value.id === `guide:${value.path}` && value.guided === undefined &&
    value.href === `${GUIDE_SOURCE_PREFIX}${revision}/${value.path.split('/').map(encodeURIComponent).join('/')}`;
}

function parseMeta(value: unknown): SearchMeta {
  if (!isRecord(value) || value.format !== SEARCH_FORMAT_VERSION || value.shardCount !== SHARD_COUNT ||
      !isString(value.version) || !/^[0-9a-f]{16}$/u.test(value.version) ||
      !isString(value.revision) || !/^[0-9a-f]{40}$/u.test(value.revision) ||
      !Array.isArray(value.docs) || !value.docs.length) throw new Error('Invalid search index metadata');
  const { docs, revision, version } = value;
  if (!docs.every(doc => isDoc(doc, revision))) throw new Error('Invalid search document metadata');
  if ((['id', 'path', 'href'] as const).some(field =>
    new Set(docs.map(doc => doc[field])).size !== docs.length)) throw new Error('Duplicate search documents');
  return { version, docs };
}

function parsePostings(value: unknown, shard: number, count: number): Postings {
  if (!isRecord(value)) throw new Error('Invalid search index shard');
  const postings: Postings = new Map();
  for (const [key, list] of Object.entries(value)) {
    if (shardOf(key) !== shard || !Array.isArray(list) || !list.length ||
        list.length % 2 !== 0 || list.length > count * 2) {
      throw new Error('Invalid search posting');
    }
    let previous = -1;
    for (let i = 0; i < list.length; i += 2) {
      const doc = list[i];
      if (!Number.isInteger(doc) || doc <= previous || doc >= count || !weights.has(list[i + 1])) {
        throw new Error('Invalid search posting');
      }
      previous = doc;
    }
    postings.set(key, list);
  }
  return postings;
}

function cached<T>(cache: Map<number, Promise<T>>, key: number, load: () => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const pending = load();
  cache.set(key, pending);
  pending.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  return pending;
}

export function createSearchClient(root: string, request: typeof fetch = fetch) {
  let current: Generation | undefined;

  async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
    const response = await request(url, init);
    if (!response.ok) throw new SearchRequestError(response.status);
    return response.json();
  }

  function load(reload = false): Generation {
    // Every generation owns its own caches, even if a revalidation keeps the same version.
    const generation: Generation = {
      reload, inFlight: 0,
      index: fetchJson(`${root}/meta.json`, { cache: reload ? 'reload' : 'no-cache' })
        .then(value => ({ meta: parseMeta(value), shards: new Map(), snippets: new Map() })),
    };
    current = generation;
    return generation;
  }

  async function loadSnippetText(generation: Generation, index: number, retry = false) {
    const { meta, snippets } = await generation.index;
    return cached(snippets, index, () =>
      fetchJson(`${root}/${meta.version}/c${index}.json`,
        retry || generation.reload ? { cache: 'reload' } : undefined).then(value => {
        if (!isString(value)) throw new Error('Invalid search snippet');
        return value;
      }));
  }

  async function searchWith(
    generation: Generation,
    parsed: ReturnType<typeof parseQuery>,
    query: string
  ): Promise<SearchResponse> {
    const { meta, shards } = await generation.index;
    const ids = [...new Set([...parsed.terms, ...parsed.pairs].map(shardOf))];
    const loaded = await Promise.all(ids.map(id => cached(shards, id,
      () => fetchJson(`${root}/${meta.version}/p${id}.json`, generation.reload ? { cache: 'reload' } : undefined)
        .then(value => parsePostings(value, id, meta.docs.length)))));
    const byId = new Map(ids.map((id, i) => [id, loaded[i]]));
    const hits: SearchHit[] = rankDocuments(parsed, (key: string) => byId.get(shardOf(key))?.get(key), meta.docs);
    return {
      hits, terms: parsed.terms,
      // Snippets must match the generation that produced the ranked links.
      async snippetFor(hit, retry = false) {
        const refresh = async () => {
          const fresh = load(true);
          const response = await run(fresh, parsed, query);
          const freshHit = response.hits.find(candidate => candidate.doc.id === hit.doc.id);
          if (!freshHit) throw new Error('Search result is no longer available after refreshing the index');
          return makeSnippet(await loadSnippetText(fresh, freshHit.index, true), parsed.terms);
        };
        if (retry) return refresh();
        try {
          return makeSnippet(await loadSnippetText(generation, hit.index), parsed.terms);
        } catch (error) {
          if (error instanceof SearchRequestError && error.status === 404) return refresh();
          throw error;
        }
      }
    };
  }

  async function run(generation: Generation, parsed: ReturnType<typeof parseQuery>, query: string) {
    generation.inFlight++;
    try { return await searchWith(generation, parsed, query); }
    finally { generation.inFlight--; }
  }

  return async function search(query: string, retry = false): Promise<SearchResponse> {
    const parsed = parseQuery(query);
    if (!parsed.terms.length) return { hits: [], terms: [], snippetFor: async () => [] };
    const start = retry && !(current?.reload && current.inFlight) ? load(true) : current ?? load();
    try {
      const result = await run(start, parsed, query);
      if (current === start || !current) return result;
    } catch (error) {
      // Explicit retry already revalidated. Automatic recovery gets one attempt.
      if (retry && current === start) throw error;
      if (current === start) load(true);
    }
    return run(current ?? load(), parsed, query);
  };
}
