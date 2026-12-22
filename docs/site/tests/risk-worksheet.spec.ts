import { expect, test } from '@playwright/test';

test('worksheet jump and row IDs remain usable through the last column', async ({ page, isMobile }) => {
  await page.goto('/pm-tools-templates/templates/risk-register-template/');
  await expect(page.getByRole('button', { name: 'Preview' })).toBeEnabled();
  const jump = page.getByRole('link', { name: 'Jump to the risk worksheet' });
  if (isMobile) await jump.tap();
  else await jump.press('Enter');
  const worksheet = page.getByRole('region', { name: /Risk Register — table 1/ });
  await expect(worksheet).toBeFocused();
  await expect(worksheet).toBeInViewport();
  await expect(worksheet).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => worksheet.evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
  const example = page.getByRole('region', { name: /Fictional example.*table 3/ });
  for (const width of [1363, 1920, 390, 320, 682]) {
    await page.setViewportSize({ width, height: width === 1363 ? 936 : 760 });
    await page.evaluate(zoom => { document.documentElement.style.fontSize = zoom; }, width === 682 ? '200%' : '100%');
    await example.evaluate(e => { e.scrollLeft = e.scrollWidth; });
    for (const id of ['R001', 'R002']) {
      const cell = example.getByRole('rowheader', { name: id, exact: true });
      await expect(cell).toBeVisible();
      const box = await cell.boundingBox();
      const region = await example.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(region!.x - 1);
      expect(box!.x + box!.width).toBeLessThan(region!.x + region!.width);
      const row = cell.locator('..');
      const status = row.locator('td:last-child');
      expect((await status.boundingBox())!.x).toBeGreaterThanOrEqual(box!.x + box!.width - 1);
      const action = row.locator('td:nth-last-child(2)');
      await expect(action).toContainText('by 2026-');
      await action.evaluate(e => e.scrollIntoView({ inline: 'start' }));
      expect((await action.boundingBox())!.x).toBeGreaterThanOrEqual(box!.x + box!.width - 1);
    }
    for (const name of ['Action and deadline', 'Status']) {
      const header = example.getByRole('columnheader', { name });
      await expect(header).toBeVisible();
      expect(await header.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
