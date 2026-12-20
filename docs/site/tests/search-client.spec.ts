import { expect, test } from '@playwright/test';
import { createSearchClient } from '../src/lib/searchClient';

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

test('refreshes metadata when a deploy removes the version backing an open result snippet', async () => {
  let metadata = 0;
  const requests: { url: string; cache: RequestCache | undefined }[] = [];
  const search = createSearchClient('/index', async (input, init) => {
    const url = String(input);
    requests.push({ url, cache: init?.cache });
    if (url.endsWith('meta.json')) return Response.json(meta(++metadata === 1 ? oldVersion : newVersion));
    if (url.includes(`/${oldVersion}/`) && /\/p\d+\.json$/.test(url)) {
      return Response.json({ charter: [0, 9] });
    }
    if (url.endsWith(`/${oldVersion}/c0.json`)) return new Response(null, { status: 404 });
    if (url.includes(`/${newVersion}/`) && /\/p\d+\.json$/.test(url)) {
      return Response.json({ charter: [1, 9] });
    }
    if (url.endsWith(`/${newVersion}/c1.json`)) return Response.json('Charter of the new version');
    throw new Error(`Unexpected request: ${url}`);
  });

  const result = await search('charter');
  const hit = result.hits.find(candidate => candidate.doc.id === 'charter');
  expect(hit).toBeDefined();
  if (!hit) throw new Error('Expected the charter search result.');
  await expect(result.snippetFor(hit)).resolves.toContainEqual({ text: 'Charter', match: true });
  expect(metadata).toBe(2);
  expect(requests.map(request => request.url)).toContain(`/index/${newVersion}/c1.json`);
  expect(requests.find(request => request.url.endsWith('meta.json') && request.cache === 'reload')).toBeDefined();
});
