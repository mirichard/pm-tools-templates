import {
  SEARCH_FORMAT_VERSION, isSafeResultHref, makeSnippet, parseQuery, rankDocuments, shardOf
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
  format: number;
  version: string;
  revision: string;
  shardCount: number;
  docs: SearchDoc[];
}

export interface SnippetSegment { text: string; match: boolean }
export interface SearchHit { doc: SearchDoc; score: number; index: number }
export interface SearchResponse { hits: SearchHit[]; terms: string[] }

type Postings = Record<string, number[]>;

const root = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/search-index`;
let metaPromise: Promise<SearchMeta> | undefined;
const shardCache = new Map<number, Promise<Postings>>();
const contentCache = new Map<number, Promise<string>>();

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`Search index request failed (${response.status})`);
  return response.json() as Promise<T>;
}

function cached<T>(cache: Map<number, Promise<T>>, key: number, load: () => Promise<T>): Promise<T> {
  let value = cache.get(key);
  if (!value) {
    value = load();
    cache.set(key, value);
    value.catch(() => cache.delete(key));
  }
  return value;
}

export function loadMeta(): Promise<SearchMeta> {
  if (!metaPromise) {
    // meta.json has a fixed URL; revalidate so a deploy never pairs stale meta with deleted shards.
    const pending = fetchJson<SearchMeta>(`${root}/meta.json`, { cache: 'no-cache' }).then(meta => {
      if (meta.format !== SEARCH_FORMAT_VERSION || !/^[0-9a-f]{16}$/.test(meta.version)) {
        throw new Error('Unsupported search index format');
      }
      // Indices must stay aligned with postings, so unsafe links are blanked rather than removed.
      meta.docs = meta.docs.map(doc => (isSafeResultHref(doc.href) ? doc : { ...doc, href: '' }));
      return meta;
    });
    pending.catch(() => { if (metaPromise === pending) metaPromise = undefined; });
    metaPromise = pending;
  }
  return metaPromise;
}

function resetIndex() {
  metaPromise = undefined;
  shardCache.clear();
  contentCache.clear();
}

/** Versioned files disappear after a redeploy; reload meta once and retry with the new version. */
async function withCurrentVersion<T>(run: (meta: SearchMeta) => Promise<T>): Promise<T> {
  const meta = await loadMeta();
  try {
    return await run(meta);
  } catch {
    if (metaPromise) {
      const current = await metaPromise.catch(() => undefined);
      if (current && current.version !== meta.version) return run(current);
    }
    resetIndex();
    return run(await loadMeta());
  }
}

export async function search(query: string): Promise<SearchResponse> {
  const parsed = parseQuery(query);
  if (!parsed.terms.length) return { hits: [], terms: [] };
  return withCurrentVersion(meta => searchWith(meta, parsed));
}

async function searchWith(meta: SearchMeta, parsed: ReturnType<typeof parseQuery>): Promise<SearchResponse> {
  const keys = [...parsed.terms, ...parsed.pairs];
  const shardIds = [...new Set(keys.map(shardOf))];
  const loaded = await Promise.all(shardIds.map(id => cached(shardCache, id,
    () => fetchJson<Postings>(`${root}/${meta.version}/p${id}.json`))));
  const shards = new Map(shardIds.map((id, i) => [id, loaded[i]]));
  const lookup = (key: string) => {
    const postings = shards.get(shardOf(key));
    return postings && Object.hasOwn(postings, key) ? postings[key] : undefined;
  };
  const hits: SearchHit[] = rankDocuments(parsed, lookup, meta.docs);
  return { hits: hits.filter(hit => hit.doc.href), terms: parsed.terms };
}

export async function snippetFor(docId: string, terms: string[]): Promise<SnippetSegment[]> {
  return withCurrentVersion(async meta => {
    // Document positions can change between versions, so resolve by stable ID.
    const index = meta.docs.findIndex(doc => doc.id === docId);
    if (index < 0) return [];
    const text = await cached(contentCache, index, () => fetchJson<string>(`${root}/${meta.version}/c${index}.json`));
    return makeSnippet(text, terms);
  });
}
