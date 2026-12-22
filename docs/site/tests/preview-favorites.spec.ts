import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SafePreview from '../src/components/SafePreview';

const home = '/pm-tools-templates/';
const risk = home + 'templates/risk-register-template/';
const file = 'domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md';

async function accessible(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations.filter(v => v.id === 'landmark-unique' || ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const small = await page.locator('button:visible, a.btn:visible, select:visible, input[type=search]:visible')
    .evaluateAll(nodes => nodes.filter(n => n.clientHeight < 42 || n.clientWidth < 42).map(n => n.outerHTML));
  expect(small).toEqual([]);
}

test('U04 reads and downloads canonical content and returns through related previews', async ({ page }) => {
  await page.goto(home);
  const input = page.locator('#search-input');
  await input.fill('risk register');
  await page.locator('#domain-filter').selectOption({ label: 'Uncertainty' });
  const entry = page.locator('a[href="' + risk + '"]');
  await expect(entry).toBeVisible();
  await entry.focus();
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(risk + '$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Risk Register Template');
  await expect(page.locator('article details')).toContainText('Template metadata');
  await expect(page.locator('article ul').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Trigger' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'View on GitHub' })).toHaveAttribute('href', new RegExp('/blob/[a-f0-9]{40}/' + file + '$'));
  await accessible(page);
  await expect(page.getByRole('button', { name: 'Markdown source' })).toBeEnabled();
  await page.getByRole('button', { name: 'Markdown source' }).press('Enter');
  const original = readFileSync('../../' + file);
  await expect(page.locator('pre[aria-label]')).toHaveText(original.toString());
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Download original/ }).press('Enter');
  expect(readFileSync(await (await download).path()).equals(original)).toBe(true);
  await expect(page.getByRole('button', { name: 'Version History' })).toBeEnabled();
  await page.getByRole('button', { name: 'Version History' }).press('Enter');
  await expect(page.locator('section time').first()).toBeVisible();
  await page.getByRole('button', { name: 'Preview' }).press('Enter');
  await page.getByRole('link', { name: 'Risk Management Plan Template' }).press('Enter');
  await expect(page).toHaveURL(/templates\/risk-management-plan-template\/$/);
  await page.getByRole('link', { name: 'Back to results' }).press('Enter');
  await expect(entry).toBeFocused();
  await expect(input).toHaveValue('risk register');
  await expect(page.locator('#domain-filter option:checked')).toHaveText('Uncertainty');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, 0);
  await page.goBack();
  await expect(page).toHaveURL(/templates\/risk-management-plan-template\/$/);
  await page.goForward();
  await expect(entry).toBeFocused();
});

test('U04 direct history errors are recoverable', async ({ page }) => {
  await page.route('**/changelog/*.json', route => route.abort(), { times: 1 });
  await page.goto(risk);
  await expect(page.getByRole('button', { name: 'Version History' })).toBeEnabled();
  await page.getByRole('button', { name: 'Version History' }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('History unavailable');
  await page.getByRole('button', { name: 'Retry history' }).press('Enter');
  await expect(page.locator('section time').first()).toBeVisible();
  await page.getByRole('link', { name: 'Back to results' }).press('Enter');
  await expect(page.locator('#search-input')).toHaveValue('');
});

test('U04 server-rendered Markdown treats HTML, handlers, code and unsafe schemes as text', async ({ page }) => {
  const content = [
    '# Sample', '<script>window.pwned=1</script>', '<img src=x onerror="window.pwned=1">',
    '[bad](javascript:alert%281%29) [bad](data:text/html,boom) [bad](//host.invalid) [bad](vbscript:bad)',
    '[missing](../missing.md) [good](https://example.org) [relative](../guide.md#read-me)',
    '~~~js\n</code><script>window.pwned=1</script>\n~~~'
  ].join('\n\n');
  const html = renderToStaticMarkup(createElement(SafePreview, {
    content, filePath: 'kit/example.md', files: new Set(['guide.md']), ids: new Map(), revision: 'a'.repeat(40)
  }));
  await page.setContent(html);
  await expect(page.locator('img,script,[onerror],iframe,object')).toHaveCount(0);
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  await expect(page.locator('code')).toContainText('<script>');
  await expect(page.getByRole('link')).toHaveCount(2);
  await expect(page.getByText('good')).toHaveAttribute('href', 'https://example.org/');
  await expect(page.getByText('relative')).toHaveAttribute('href', /\/guide.md#read-me$/);
});

test('U05 keyboard favorites persist, remove and restore browse state', async ({ page }) => {
  await page.goto(home);
  await page.locator('#search-input').fill('risk register');
  const add = page.getByRole('button', { name: 'Add Risk Register Template to favorites', exact: true });
  await expect(add).toBeEnabled();
  await add.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Risk Register Template from favorites', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await accessible(page);
  const favorites = page.getByRole('link', { name: /My Favorites/ });
  await favorites.press('Enter');
  const remove = page.getByRole('button', { name: 'Remove Risk Register Template from favorites', exact: true });
  await expect(remove).toBeVisible();
  await page.reload();
  await expect(remove).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  expect(await remove.evaluate(n => getComputedStyle(n).outlineStyle)).toBe('solid');
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'No favorites yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse Templates' })).toBeFocused();
  await accessible(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#search-input')).toHaveValue('risk register');
  await expect(favorites).toBeFocused();
  await expect(add).toBeVisible();
});

test('U05 invalid storage is reported and preserved', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pmtt_favs', '{'));
  for (const path of [home, home + 'favorites/']) {
    await page.goto(path);
    await expect(page.getByRole('alert')).toContainText('could not be read');
    expect(await page.evaluate(() => localStorage.getItem('pmtt_favs'))).toBe('{');
  }
});

test('U04 returns to an expanded result set and preserves keyboard context', async ({ page }) => {
  await page.goto(home);
  await page.locator('#search-input').fill('risk');
  await page.getByRole('button', { name: 'Show more results' }).press('Enter');
  const selected = page.locator('#search-results li:nth-child(n + 21) h2 a[href*="/pm-tools-templates/templates/"]').first();
  await selected.focus();
  const href = await selected.getAttribute('href');
  const count = await page.locator('#search-results > li').count();
  expect(count).toBeGreaterThan(20);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Back to results' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('#search-results > li')).toHaveCount(count);
  await expect(page.locator('a[href="' + href + '"]')).toBeFocused();
  await page.goForward();
  await page.getByRole('link', { name: 'Back to results' }).press('Enter');
  await expect(page.locator('#search-results > li')).toHaveCount(count);
  await expect(page.locator('a[href="' + href + '"]')).toBeFocused();
});

for (const detail of [false, true]) {
  test('U04/U05 delayed scripts announce pending actions on ' + (detail ? 'detail' : 'browse'), async ({ page }) => {
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/assets/*.js', async route => { await ready; await route.continue(); });
    await page.goto(detail ? risk : home, { waitUntil: 'domcontentloaded' });
    const action = page.getByRole('button', {
      name: detail ? 'Version History' : 'Add Risk Register Template to favorites', exact: true
    });
    try {
      await expect(action).toBeDisabled();
      if (detail) {
        await expect(page.getByRole('button', { name: 'Markdown source' })).toBeDisabled();
        await expect(page.getByRole('link', { name: 'Download original (.md)' })).toHaveAttribute('href', /\.md$/);
        await expect(page.getByText('Loading preview controls…')).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: 'Show All Favorites' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Clear search and filters' })).toBeDisabled();
        await expect(page.getByText('Loading favorites and filter actions…')).toBeVisible();
      }
    } finally {
      release();
    }
    await expect(action).toBeEnabled();
    await action.press('Enter');
    if (detail) await expect(page.locator('section time').first()).toBeVisible();
    else await expect(page.getByRole('button', { name: 'Remove Risk Register Template from favorites', exact: true })).toBeFocused();
  });
}

test('U05 saved favorites never show a false empty state during startup', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pmtt_favs', '["risk-register-template"]'));
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/*.js', async route => { await ready; await route.continue(); });
  await page.goto(home + 'favorites/', { waitUntil: 'domcontentloaded' });
  try {
    await expect(page.getByRole('status')).toHaveText('Loading favorites…');
    await expect(page.getByText('No favorites yet')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('link', { name: 'Risk Register Template', exact: true })).toBeVisible();
  await expect(page.getByText('No favorites yet')).toHaveCount(0);
});
