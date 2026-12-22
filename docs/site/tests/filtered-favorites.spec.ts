import { expect, test } from '@playwright/test';

for (const query of ['', 'risk']) {
  test('U05 removal keeps keyboard focus in filtered ' + (query ? 'search' : 'browse'), async ({ page }) => {
    await page.goto('/pm-tools-templates/');
    if (query) {
      await page.getByRole('searchbox').fill(query);
      await expect(page.getByRole('status')).toContainText('for “risk”');
    }
    const add = page.getByRole('button', { name: /^Add .+ to favorites$/ });
    await expect(add.first()).toBeEnabled();
    await add.first().press('Enter');
    await add.first().press('Space');
    await page.getByRole('button', { name: 'Show All Favorites' }).press('Space');
    const remove = page.getByRole('button', { name: /^Remove .+ from favorites$/ });
    await expect(remove).toHaveCount(2);
    await remove.first().press('Enter');
    await expect(remove).toHaveCount(1);
    await expect(remove).toBeFocused();
    await page.keyboard.press('Space');
    await expect(remove).toHaveCount(0);
    const toggle = page.getByRole('button', { name: 'Show all templates', exact: true });
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveCSS('outline-style', 'solid');
    await expect(page.getByRole('heading', { name: query ? /No results for/ : 'No templates found' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('pmtt_favs'))).toBe('[]');
    await page.keyboard.press('Enter');
    await expect(add.first()).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveValue(query);
  });
}
