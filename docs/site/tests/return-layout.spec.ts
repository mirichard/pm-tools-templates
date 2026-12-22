import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const interrupt of [false, true]) {
  test('U04 late excerpts ' + (interrupt ? 'respect user intervention' : 'restore the expanded page position'), async ({ page }) => {
    await page.goto('/pm-tools-templates/');
    const search = page.getByRole('searchbox');
    await search.fill('project');
    await page.getByRole('button', { name: 'Show more results' }).press('Enter');
    const link = page.locator('#search-results .template-title a').nth(20);
    await expect(link).toBeFocused();
    const snippets = page.locator('.search-snippet');
    await expect(snippets).toHaveCount(40);
    await expect(link).toBeInViewport({ ratio: 1 });
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    const back = page.getByRole('link', { name: 'Back to results' });
    await expect(back).toBeVisible();
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/search-index\/[^/]+\/c\d+\.json$/, async route => {
      await hold;
      await route.continue();
    });
    await back.press('Enter');
    await expect(page.locator('[data-snippet-pending]')).toHaveCount(40);
    if (interrupt) await search.press('Home');
    release();
    await expect(snippets).toHaveCount(40);
    await expect(search).toHaveValue('project');
    await expect(interrupt ? search : link).toBeFocused();
    if (!interrupt) {
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
      await page.goBack();
      await expect(back).toBeVisible();
      await page.goForward();
      await expect(snippets).toHaveCount(40);
      await expect(link).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
    }
  });
}

test('U05 preview links switch theme without low-contrast intermediate colors', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/pm-tools-templates/templates/risk-register-template/');
  const links = page.locator('.viewer li a[rel="noopener noreferrer"]');
  await expect(links.first()).toBeVisible();
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    const contrast = new AxeBuilder({ page }).include(".viewer").withRules(["color-contrast"]).analyze();
    const samples = await links.evaluateAll(async nodes => {
      const frames = [];
      for (let i = 0; i < 15; i++) {
        await new Promise(requestAnimationFrame);
        frames.push(nodes.map(node => getComputedStyle(node).color));
      }
      return frames;
    });
    for (const frame of samples) expect(frame).toEqual(samples.at(-1));
    const report = await contrast;
    expect(report.violations).toEqual([]);
  }
});
