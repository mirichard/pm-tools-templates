import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const HOME = '/pm-tools-templates/';
const locked = JSON.parse(fs.readFileSync(new URL('./fixtures/search-locked-queries.json', import.meta.url), 'utf8'));
const answerable: { query: string; primary: string }[] = locked.queries.filter((q: { primary: string | null }) => q.primary);
// Warm p95 is the approved gate (<500 ms). Small cross-browser cold runs below are smoke checks; the separate Chromium Pixel 7 test enforces the approved #1560 cold profiles.
const WARM_P95_MS = 500;
const COLD_P95_MS = 1500;
// Throttled cold smoke (~Fast 3G: 150 ms RTT, 1.6 Mbps down). Chromium uses CDP network
// emulation; other engines delay each response by the same RTT plus its transfer time at 1.6 Mbps.
const THROTTLED_COLD_MAX_MS = 3000;
const THROTTLE = { latencyMs: 150, bytesPerSecond: 200_000 };

async function throttleNetwork(context: BrowserContext, page: Page, browserName: string) {
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: THROTTLE.latencyMs, downloadThroughput: THROTTLE.bytesPerSecond, uploadThroughput: 93_750 });
    return;
  }
  await context.route('**/*', async route => {
    const started = Date.now();
    const response = await route.fetch();
    const body = await response.body();
    const delay = THROTTLE.latencyMs + (body.length / THROTTLE.bytesPerSecond) * 1000 - (Date.now() - started);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    await route.fulfill({ response, body });
  });
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
const status = (page: Page) => page.getByRole('status');

async function timedQuery(page: Page, query: string) {
  const input = page.getByLabel(/Search templates and guides/);
  await input.fill('');
  await expect(status(page)).toContainText('templates');
  const started = Date.now();
  await input.fill(query);
  await expect(status(page)).toContainText(`for “${query.trim()}”`);
  return Date.now() - started;
}

test('cold and warm input-to-results latency meet the performance gates', async ({ page, browser, browserName }, info) => {
  const cold: number[] = [];
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({ ...info.project.use });
    const fresh = await context.newPage();
    await fresh.goto(HOME);
    await expect(fresh.getByLabel(/Search templates and guides/)).toBeEditable();
    cold.push(await timedQuery(fresh, answerable[i].query));
    await context.close();
  }
  const throttled: number[] = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ ...info.project.use });
    const fresh = await context.newPage();
    await fresh.goto(HOME);
    await expect(fresh.getByLabel(/Search templates and guides/)).toBeEditable();
    await throttleNetwork(context, fresh, browserName);
    throttled.push(await timedQuery(fresh, answerable[i + 15].query));
    await context.close();
  }
  await page.goto(HOME);
  await timedQuery(page, 'project charter');
  const warm: number[] = [];
  for (let round = 0; round < 2; round++) for (const { query } of answerable) warm.push(await timedQuery(page, query));
  const result = {
    project: info.project.name,
    throttleMethod: browserName === 'chromium' ? 'cdp' : 'route-delay',
    cold: { n: cold.length, p50: percentile(cold, 0.5), p95: percentile(cold, 0.95) },
    throttledCold: { n: throttled.length, max: Math.max(...throttled) },
    warm: { n: warm.length, p50: percentile(warm, 0.5), p95: percentile(warm, 0.95) }
  };
  console.log(`search-performance ${JSON.stringify(result)}`);
  await info.attach('search-performance.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  expect(result.warm.p95).toBeLessThan(WARM_P95_MS);
  expect(result.cold.p95).toBeLessThan(COLD_P95_MS);
  expect(result.throttledCold.max).toBeLessThan(THROTTLED_COLD_MAX_MS);
});

// Approved Dec 21: 20 fresh contexts per CPU / CPU+Fast 3G cold-index profile.
// CDP CPU throttling is a supplemental mobile emulation, not a physical device.
// Keep the earlier small cross-engine smoke; do not equate route-delay with CDP.
test('approved Pixel 7 cold-index latency profiles meet #1560 thresholds', async ({ browser, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'mobile',
    'Approved cold qualification is Chromium Pixel 7 emulation with CDP CPU/network throttling.');
  test.setTimeout(240_000);
  expect(answerable.length).toBeGreaterThanOrEqual(20);
  const runProfile = async (network: boolean) => {
    const samples: number[] = [];
    for (const { query } of answerable.slice(0, 20)) {
      const context = await browser.newContext({ ...info.project.use });
      try {
        const fresh = await context.newPage();
        const cdp = await context.newCDPSession(fresh);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        const indexRequests: string[] = [];
        fresh.on('request', request => {
          if (request.url().includes('/search-index/')) indexRequests.push(request.url());
        });
        await fresh.goto(HOME);
        await fresh.waitForLoadState('networkidle');
        const input = fresh.getByLabel(/Search templates and guides/);
        await expect(input).toBeEditable();
        expect(indexRequests).toEqual([]);
        // Cold index, not page-navigation time: set transport before committed input.
        if (network) await throttleNetwork(context, fresh, browserName);
        const started = performance.now();
        await input.fill(query);
        await expect(status(fresh)).toContainText(`for “${query.trim()}”`);
        await expect(fresh.getByRole('list', { name: 'Search results' }).getByRole('link').first()).toBeVisible();
        samples.push(Math.ceil(performance.now() - started));
        expect(indexRequests.some(url => new URL(url).pathname.endsWith('/meta.json'))).toBe(true);
        expect(indexRequests.some(url => /\/p\d+\.json$/.test(new URL(url).pathname))).toBe(true);
        await expect(fresh.locator('.search-error')).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
    return { n: samples.length, p50: percentile(samples, 0.5), p95: percentile(samples, 0.95),
      max: Math.max(...samples), samples };
  };
  const cpuCold = await runProfile(false);
  const cpuFast3GCold = await runProfile(true);
  const result = { project: info.project.name, browserVersion: browser.version(), cpuThrottle: 4,
    network: { downloadBytesPerSecond: THROTTLE.bytesPerSecond, uploadBytesPerSecond: 93_750,
      latencyMs: THROTTLE.latencyMs }, cpuCold, cpuFast3GCold };
  console.log(`search-approved-cold-performance ${JSON.stringify(result)}`);
  await info.attach('search-approved-cold-performance.json', { body: JSON.stringify(result, null, 2),
    contentType: 'application/json' });
  expect(cpuCold.n).toBe(20);
  expect(cpuFast3GCold.n).toBe(20);
  expect(cpuCold.p95).toBeLessThan(1000);
  expect(cpuFast3GCold.p95).toBeLessThan(2500);
  expect(cpuFast3GCold.max).toBeLessThan(3000);
});

test('index is fetched lazily in shards, never as a monolith', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/search-index/')) requests.push(new URL(request.url()).pathname); });
  await page.goto(HOME);
  await page.waitForLoadState('networkidle');
  expect(requests).toEqual([]);
  await timedQuery(page, 'risk register');
  await expect(page.locator('.search-snippet mark').first()).toBeVisible();
  const postings = requests.filter(path => /\/p\d+\.json$/.test(path));
  expect(requests.some(path => path.endsWith('/meta.json'))).toBe(true);
  expect(postings.length).toBeGreaterThan(0);
  expect(postings.length).toBeLessThanOrEqual(3);
});

test('keyboard users can search, hear the result count, and open a canonical result', async ({ page }) => {
  await page.goto(HOME);
  const input = page.getByLabel(/Search templates and guides/);
  await input.focus();
  await page.keyboard.type('Project Charter Template');
  await expect(status(page)).toHaveAttribute('aria-live', 'polite');
  await expect(status(page)).toContainText(/\d+ results? for “Project Charter Template”/);
  const first = page.getByRole('list', { name: 'Search results' }).getByRole('link').first();
  await expect(first).toHaveText('Project Charter Template');
  await expect(first).toHaveAttribute('href', '/pm-tools-templates/templates/project_charter_template/');
  // Tab order: search input → methodology filter → favorites toggle → first result.
  for (const name of ['methodology-filter', null]) {
    await page.keyboard.press('Tab');
    if (name) await expect(page.locator(`#${name}`)).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/pm-tools-templates\/templates\/project_charter_template\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Charter/i);
});

test('guide results link to revision-pinned sources and snippets are safe text', async ({ page }) => {
  await page.goto(HOME);
  await timedQuery(page, 'Stakeholder Register Simple');
  const hrefs = await page.getByRole('list', { name: 'Search results' }).getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href')));
  expect(hrefs.some(href => /^https:\/\/github\.com\/mirichard\/pm-tools-templates\/blob\/[0-9a-f]{40}\/quick-start-kits\//.test(href || ''))).toBe(true);
  await page.evaluate(() => { (window as unknown as { __xss?: number }).__xss = 0; });
  await timedQuery(page, '<img src=x onerror=window.__xss=1>');
  await expect(page.locator('.search-results img')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBe(0);
});

test('negative queries show a helpful empty state', async ({ page }) => {
  await page.goto(HOME);
  await timedQuery(page, 'zzqnoneword');
  await expect(status(page)).toContainText('0 results for “zzqnoneword”');
  await expect(page.getByRole('heading', { name: 'No results for “zzqnoneword”' })).toBeVisible();
});

test('a query typed before the page becomes interactive is kept and searched', async ({ page }) => {
  let release!: () => void;
  const hydrated = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/*.js', async route => { await hydrated; await route.continue(); });
  await page.goto(HOME, { waitUntil: 'domcontentloaded' });
  const input = page.getByLabel(/Search templates and guides/);
  const methodology = page.getByLabel(/Methodology/);
  await input.fill('risk register');
  await methodology.selectOption('agile');
  release();
  await expect(status(page)).toContainText('for “risk register”');
  await expect(input).toHaveValue('risk register');
  await expect(methodology).toHaveValue('agile');
});

test('index load failure falls back to title search and recovers on retry', async ({ page }) => {
  await page.route('**/search-index/**', route => route.abort());
  await page.goto(HOME);
  await page.getByLabel(/Search templates and guides/).fill('risk register');
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  await expect(page.locator('.template-grid .template-card').first()).toBeVisible();
  await page.unroute('**/search-index/**');
  await page.getByRole('button', { name: 'Retry full search' }).click();
  await expect(status(page)).toContainText('for “risk register”');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('wrong-shape JSON shows fallback, then a repaired index distinguishes hits from no results', async ({ page }) => {
  const postings = /\/search-index\/[^/]+\/p\d+\.json$/;
  await page.route(postings, route => route.fulfill({ json: { risk: 'not-a-posting-array' } }));
  await page.goto(HOME);
  await page.getByLabel(/Search templates and guides/).fill('risk register');
  await expect(page.getByRole('alert')).toContainText('Showing title and description matches');
  await expect(page.locator('.template-grid').getByRole('link', { name: /risk register/i }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /No results/ })).toHaveCount(0);
  await page.unroute(postings);
  await page.getByRole('button', { name: 'Retry full search' }).click();
  await expect(page.getByRole('list', { name: 'Search results' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await timedQuery(page, 'zzqnoneword');
  await expect(page.getByRole('heading', { name: /No results/ })).toBeVisible();
});

test('invalid snippet displays a description and can be retried without losing ranked results', async ({ page }) => {
  const snippets = /\/search-index\/[^/]+\/c\d+\.json$/;
  await page.route(snippets, route => route.fulfill({ json: { invalid: 'not plain text' } }));
  await page.goto(HOME);
  await timedQuery(page, 'project charter template');
  const charter = page.getByRole('list', { name: 'Search results' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'Project Charter Template', exact: true }) });
  await expect(charter.getByText('Search excerpt unavailable.')).toBeVisible();
  await page.unroute(snippets);
  await charter.getByRole('button', { name: /Retry excerpt/ }).click();
  await expect(charter.locator('.search-snippet mark').first()).toBeVisible();
});

test('broad searches expose remaining results by keyboard without fetching hidden excerpts', async ({ page }) => {
  const snippets = new Set<string>();
  page.on('request', request => {
    if (/\/search-index\/[^/]+\/c\d+\.json$/.test(request.url())) snippets.add(request.url());
  });
  await page.goto(HOME);
  await timedQuery(page, 'project');
  const rows = page.getByRole('list', { name: 'Search results' }).getByRole('listitem');
  await expect(status(page)).toContainText('showing 20');
  await expect(rows).toHaveCount(20);
  await expect.poll(() => snippets.size).toBe(20);
  const button = page.getByRole('button', { name: 'Show more results' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(40);
  await expect(status(page)).toContainText('showing 40');
  await expect(rows.nth(20).getByRole('heading').getByRole('link')).toBeFocused();
  await page.getByLabel(/Methodology/).selectOption('agile');
  expect(await rows.count()).toBeLessThanOrEqual(20);
  await page.getByLabel(/Methodology/).selectOption('all');
  await expect(rows).toHaveCount(20);
});

test('a redeploy that removes the cached index version is recovered transparently', async ({ page }) => {
  let metaRequests = 0;
  await page.route('**/search-index/meta.json', async route => {
    metaRequests += 1;
    const response = await route.fetch();
    const meta = await response.json();
    // First response simulates meta from a previous deploy whose shard directory no longer exists.
    if (metaRequests === 1) meta.version = '0000000000000000';
    await route.fulfill({ response, json: meta });
  });
  await page.goto(HOME);
  await timedQuery(page, 'risk register');
  await expect(page.locator('.search-snippet mark').first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(metaRequests).toBe(2);
});

async function routePreviousDeploy(page: Page, log: string[]) {
  const oldVersion = 'f'.repeat(16);
  const oldRevision = '1'.repeat(40);
  let real: { version: string; revision: string } | undefined;
  let metaRequests = 0;
  await page.route('**/search-index/**', async route => {
    const url = route.request().url();
    log.push(url);
    if (url.endsWith('/meta.json')) {
      metaRequests += 1;
      const response = await route.fetch();
      const meta = await response.json();
      real = { version: meta.version, revision: meta.revision };
      if (metaRequests > 1) return route.fulfill({ response, json: meta });
      // The previous deploy: different generation and source revision, with consistent guide links.
      const old = JSON.parse(JSON.stringify(meta).replaceAll(meta.revision, oldRevision));
      old.version = oldVersion;
      return route.fulfill({ response, json: old });
    }
    if (url.includes(`/${oldVersion}/`)) {
      // Rankings from the previous deploy remain cached; its excerpts were removed by the new deploy.
      if (/\/c\d+\.json$/.test(url)) return route.fulfill({ status: 404, body: '' });
      return route.continue({ url: url.replace(oldVersion, real!.version) });
    }
    return route.continue();
  });
  return { oldRevision, real: () => real!, metaRequests: () => metaRequests };
}

test('a deploy that removes displayed excerpts refreshes the whole result set from one generation', async ({ page }) => {
  const log: string[] = [];
  const deploy = await routePreviousDeploy(page, log);
  await page.goto(HOME);
  await timedQuery(page, 'Stakeholder Register Simple');
  const results = page.getByRole('list', { name: 'Search results' });
  await expect(results.locator('.search-snippet mark').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Refresh results/ })).toHaveCount(0);
  expect(deploy.metaRequests()).toBe(2);
  const hrefs = await results.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href') || ''));
  const guides = hrefs.filter(href => href.startsWith('https://github.com/'));
  expect(guides.length).toBeGreaterThan(0);
  expect(guides.every(href => href.includes(`/blob/${deploy.real().revision}/`))).toBe(true);
  expect(hrefs.some(href => href.includes(deploy.oldRevision))).toBe(false);
  // No excerpt of the new generation was requested while the previous deploy's results were displayed.
  const refreshed = log.findIndex((url, i) => i > 0 && url.endsWith('/meta.json'));
  expect(log.slice(0, refreshed).some(url => url.includes(`/${deploy.real().version}/c`))).toBe(false);
});

test('a persistently stale excerpt offers an explicit refresh instead of looping', async ({ page }) => {
  const snippets = /\/search-index\/[^/]+\/c\d+\.json$/;
  let metaRequests = 0;
  page.on('request', request => { if (request.url().endsWith('/search-index/meta.json')) metaRequests += 1; });
  await page.route(snippets, route => route.fulfill({ status: 404, body: '' }));
  await page.goto(HOME);
  await timedQuery(page, 'project charter template');
  const charter = page.getByRole('list', { name: 'Search results' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'Project Charter Template', exact: true }) });
  await expect(charter.getByRole('button', { name: /Refresh results/ })).toBeVisible();
  const settled = metaRequests;
  expect(settled).toBeLessThanOrEqual(3);
  await page.waitForTimeout(500);
  expect(metaRequests).toBe(settled);
  await page.unroute(snippets);
  await charter.getByRole('button', { name: /Refresh results/ }).click();
  await expect(charter.locator('.search-snippet mark').first()).toBeVisible();
});

test('existing browse, methodology and favorites behaviour is preserved with search', async ({ page }) => {
  await page.goto(HOME);
  await expect(status(page)).toContainText('150 of 150 templates');
  await timedQuery(page, 'sprint');
  const favorite = page.getByRole('button', { name: /Add Sprint Planning Template to favorites/ });
  await favorite.click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pmtt_favs') || '[]'))).toContain('sprint_planning_template');
  await page.getByRole('button', { name: /Show All/ }).click();
  await expect(page.getByRole('list', { name: 'Search results' }).getByRole('link')).toHaveText(['Sprint Planning Template']);
  await page.getByLabel(/Search templates and guides/).fill('');
  await expect(status(page)).toContainText('1 of 150 templates');
});

test('search states have no automatically detectable WCAG A/AA violations', async ({ page }) => {
  await page.goto(HOME);
  await timedQuery(page, 'risk mitigation');
  await expect(page.locator('.search-snippet mark').first()).toBeVisible();
  const results = await new AxeBuilder({ page }).include('.search-section').include('.search-results')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});
