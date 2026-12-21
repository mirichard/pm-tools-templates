import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { marked } from 'marked';

const siteApp = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const dashboardApp = readFileSync(new URL('../../curation-dashboard/dashboard.js', import.meta.url), 'utf8');

// Intercept all fixture requests: no external site, real project data, or
// network dependency is needed for the negative security tests.
test('preview preserves Markdown and renders untrusted names and markup safely', async ({ page }) => {
  const unauthorized = [];
  await page.route('https://blocked.invalid/**', async route => { unauthorized.push(route.request().url()); await route.abort(); });
  await page.route('https://fixture.invalid/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="file-list"></div><article id="content" tabindex="0"></article><input id="search"><div id="consent"><button id="consent-yes"></button><button id="consent-no"></button></div><section id="preview"></section><script src="/app.js" type="module"></script>' });
    if (pathname === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: siteApp });
    if (pathname === '/api/index') return route.fulfill({ json: { files: ['<img src=x onerror=window.__fixtureExecuted=1>/literal.md', 'docs/a.md', '__proto__/b.md'] } });
    if (pathname === '/api/preview') return route.fulfill({ json: { tokens: marked.lexer([
      '# Charter', '', '| Column |', '| --- |', '| Value |', '',
      '`safe`', '', '- [x] Complete', '',
      '[internal](#section) [external](https://example.test/a) [blocked](javascript:window.__fixtureExecuted=1)', '',
      '<a id="section"></a>', '',
      '<svg onload="window.__fixtureExecuted=1"></svg>', '',
      '<img src="https://blocked.invalid/unsafe" onerror="window.__fixtureExecuted=1">', '',
      '<form action="https://blocked.invalid/"><input name="password"></form>', '',
      '<iframe src="https://blocked.invalid/iframe"></iframe>'
    ].join('\n')) } });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('https://fixture.invalid/');
  await expect(page.locator('#content h1')).toHaveText('Charter');
  await expect(page.locator('#content td')).toHaveText('Value');
  await expect(page.locator('#content input[type="checkbox"]')).toBeDisabled();
  await expect(page.locator('#content input[type="checkbox"]')).toBeChecked();
  expect(await page.getByText('blocked', { exact: true }).getAttribute('href')).toBeNull();
  await expect(page.getByText('external', { exact: true })).toHaveAttribute('href', 'https://example.test/a');
  await expect(page.locator('#content svg, #content form, #content iframe, #content img, #file-list img')).toHaveCount(0);
  await expect(page.locator('#content a#section')).toHaveCount(1);
  expect(unauthorized).toEqual([]);
  await expect(page.locator('#file-list .file-item')).toHaveCount(3);
  expect(await page.evaluate(() => window.__fixtureExecuted)).toBeUndefined();
});

test('curation table uses literal data and preserves valid tier styling', async ({ page }) => {
  await page.route('https://dashboard.invalid/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="lastUpdated"></div><div id="premiumCount"></div><div id="featuredCount"></div><div id="recommendedCount"></div><div id="standardCount"></div><div id="communityCount"></div><canvas id="scoreChart"></canvas><canvas id="tierChart"></canvas><button id="refreshBtn"></button><table><tbody id="templatesTableBody"></tbody></table><script>window.Chart=class {destroy(){}}</script><script src="/dashboard.js"></script>' });
    if (pathname === '/dashboard.js') return route.fulfill({ contentType: 'text/javascript', body: dashboardApp });
    if (pathname.endsWith('curation-metrics.json')) return route.fulfill({ json: { templates: [
      { name: '<img src=x onerror=window.__fixtureExecuted=1>', tier: 'premium', overallScore: 9.4, categoryScores: { quality: '<img src=x onerror=window.__fixtureExecuted=1>', community: 4, engagement: 3, maintenance: 2, innovation: 1 }, lastUpdated: '2026-12-21' },
      { name: 'second', tier: '<svg onload=window.__fixtureExecuted=1>', overallScore: 'bad', categoryScores: {}, lastUpdated: '2026-12-21' }
    ], lastGenerated: '2026-12-21', totals: { premium: 1, featured: 0, recommended: 0, standard: 0, community: 0 }, scoreBuckets: [], tierDistribution: [] } });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('https://dashboard.invalid/');
  await expect(page.locator('#templatesTableBody tr')).toHaveCount(2);
  await expect(page.locator('#templatesTableBody tr').first().locator('td').first()).toHaveText('<img src=x onerror=window.__fixtureExecuted=1>');
  await expect(page.locator('#templatesTableBody .tier-premium')).toHaveCount(1);
  await expect(page.locator('#templatesTableBody img, #templatesTableBody svg')).toHaveCount(0);
  await expect(page.getByText('N/A', { exact: true })).toHaveCount(1);
  expect(await page.evaluate(() => window.__fixtureExecuted)).toBeUndefined();
});
