import { expect, test } from '@playwright/test';
import { StaleSearchIndexError, createSearchClient } from '../src/lib/searchClient';

const oldVersion = 'a'.repeat(16);
const newVersion = 'b'.repeat(16);
const charter = {
  id: 'charter', kind: 'template', path: 'charter.md', title: 'Charter',
  description: '', tags: [], methodology: 'universal', href: '/pm-tools-templates/templates/charter/'
};
const other = { ...charter, id: 'other', path: 'other.md', title: 'Other', href: '/pm-tools-templates/templates/other/' };
const meta = (version = oldVersion) => ({
  format: 1, version, revision: 'c'.repeat(40), shardCount: 64,
  docs: version === oldVersion ? [charter] : [other, charter]
});
test('rejects invalid metadata and malformed posting values before ranking', async () => {
  for (const corrupt of [
    { ...meta(), shardCount: 12 }, { ...meta(), docs: [charter, charter] },
    { ...meta(), docs: [{ ...charter, tags: [42] }] },
    { ...meta(), docs: [{ ...charter, href: other.href }] },
    { ...meta(), docs: [{ ...charter, guided: 'project-charter' }] },
  ]) {
    const search = createSearchClient('/index', async () => Response.json(corrupt));
    await expect(search('charter')).rejects.toThrow(/metadata|Duplicate/);
  }
  for (const corrupt of ['not-a-posting-array', [], [0], [1, 1], [-1, 1], [0.2, 1], [0, -1], [0, 3.5], [0, 0], [0, null], [0, 1, 0, 3]]) {
    const search = createSearchClient('/index', async input =>
      Response.json(String(input).endsWith('meta.json') ? meta() : { charter: corrupt }));
    await expect(search('charter')).rejects.toThrow('Invalid search posting');
  }
  const search = createSearchClient('/index', async input =>
    Response.json(String(input).endsWith('meta.json') ? meta() : {}));
  await expect(search('charter')).resolves.toMatchObject({ hits: [] });
  await expect(search('constructor')).resolves.toMatchObject({ hits: [] });
  const searchConstructor = createSearchClient('/index', async input =>
    Response.json(String(input).endsWith('meta.json') ? meta() : { constructor: [0, 9] }));
  await expect(searchConstructor('constructor')).resolves.toMatchObject({ hits: [{ doc: charter }] });
});

test('late stale failures cannot evict fresh postings or mix snippet positions during overlapping retries', async () => {
  let releaseOld!: (value: Response) => void;
  const oldPostings = new Promise<Response>(resolve => { releaseOld = resolve; });
  let releaseNew!: (value: Response) => void;
  const newPostings = new Promise<Response>(resolve => { releaseNew = resolve; });
  let startedOld!: () => void;
  const oldStarted = new Promise<void>(resolve => { startedOld = resolve; });
  let startedNew!: () => void;
  const newStarted = new Promise<void>(resolve => { startedNew = resolve; });
  let metadata = 0;
  let freshShards = 0;
  const snippets: string[] = [];
  const search = createSearchClient('/index', async input => {
    const url = String(input);
    if (url.endsWith('meta.json')) return Response.json(meta(++metadata === 1 ? oldVersion : newVersion));
    if (/\/p\d+\.json$/.test(url)) {
      if (url.includes(oldVersion)) { startedOld(); return oldPostings; }
      freshShards++;
      startedNew();
      return newPostings;
    }
    snippets.push(url);
    return Response.json('Charter of the new version');
  });
  const stale = search('charter');
  await oldStarted;
  const retry = search('charter', true);
  await newStarted;
  const overlapping = search('charter', true);
  releaseOld(Response.json({ charter: 'corrupt' }));
  releaseNew(Response.json({ charter: [1, 9] }));
  for (const response of await Promise.all([stale, retry, overlapping])) {
    expect(response.hits[0]).toMatchObject({ index: 1, doc: charter });
    expect(await response.snippetFor(response.hits[0])).toContainEqual({ text: 'Charter', match: true });
  }
  expect(metadata).toBe(2);
  expect(freshShards).toBe(1);
  expect(snippets).toEqual([`/index/${newVersion}/c1.json`]);
});

test('a deploy that removes the result generation never pairs a new excerpt with an old link or revision', async () => {
  const oldRevision = 'c'.repeat(40);
  const newRevision = 'd'.repeat(40);
  const guide = (revision: string) => ({
    id: 'guide:docs/charter-guide.md', kind: 'guide', path: 'docs/charter-guide.md', title: 'Charter guide',
    description: '', tags: [], methodology: 'universal',
    href: `https://github.com/mirichard/pm-tools-templates/blob/${revision}/docs/charter-guide.md`
  });
  let metadata = 0;
  const requests: { url: string; cache: RequestCache | undefined }[] = [];
  const search = createSearchClient('/index', async (input, init) => {
    const url = String(input);
    requests.push({ url, cache: init?.cache });
    if (url.endsWith('meta.json')) {
      return Response.json(++metadata === 1
        ? { format: 1, version: oldVersion, revision: oldRevision, shardCount: 64, docs: [guide(oldRevision)] }
        : { format: 1, version: newVersion, revision: newRevision, shardCount: 64, docs: [other, guide(newRevision)] });
    }
    if (url.includes(`/${oldVersion}/`) && /\/p\d+\.json$/.test(url)) return Response.json({ charter: [0, 9] });
    if (url.includes(`/${oldVersion}/`)) return new Response(null, { status: 404 });
    if (url.includes(`/${newVersion}/`) && /\/p\d+\.json$/.test(url)) return Response.json({ charter: [1, 9] });
    if (url.endsWith(`/${newVersion}/c1.json`)) return Response.json('Charter guide, new revision');
    throw new Error(`Unexpected request: ${url}`);
  });

  const stale = await search('charter');
  expect(stale.hits[0].doc.href).toContain(oldRevision);
  for (const retry of [false, true]) {
    await expect(stale.snippetFor(stale.hits[0], retry)).rejects.toBeInstanceOf(StaleSearchIndexError);
  }
  // The stale result set never received another generation's excerpt, and metadata was revalidated once.
  expect(requests.filter(request => request.url.includes(newVersion))).toEqual([]);
  expect(requests.filter(request => request.url.endsWith('meta.json')).map(request => request.cache))
    .toEqual(['no-cache', 'reload']);

  const fresh = await search('charter');
  expect(fresh.hits).toHaveLength(1);
  expect(fresh.hits[0]).toMatchObject({ index: 1, doc: { href: guide(newRevision).href } });
  await expect(fresh.snippetFor(fresh.hits[0])).resolves.toContainEqual({ text: 'Charter', match: true });
  expect(requests.filter(request => request.url.endsWith('meta.json'))).toHaveLength(2);
});

test('snippet failures other than a missing generation do not refresh the index', async () => {
  let metadata = 0;
  const search = createSearchClient('/index', async input => {
    const url = String(input);
    if (url.endsWith('meta.json')) { metadata++; return Response.json(meta()); }
    if (/\/p\d+\.json$/.test(url)) return Response.json({ charter: [0, 9] });
    return new Response(null, { status: 500 });
  });
  const result = await search('charter');
  const error = await result.snippetFor(result.hits[0]).catch(reason => reason);
  expect(error).not.toBeInstanceOf(StaleSearchIndexError);
  expect(String(error)).toContain('500');
  expect(metadata).toBe(1);
});
