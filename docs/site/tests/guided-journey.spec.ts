import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Deployment-equivalent: Astro site + editor built under /pm-tools-templates/customize/ (same artifact layout as Pages).
const HOME = '/pm-tools-templates/';

test('find → select → complete → download → use journey works on the built artifact', async ({ page }, info) => {
  const started = Date.now();
  await page.goto(HOME);
  await page.getByLabel(/Search templates and guides/).fill('Project Charter Template');
  const results = page.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('link').first()).toHaveText('Project Charter Template');
  const ctas = results.getByRole('link', { name: /^Start guided/ });
  await expect(ctas).toHaveCount(1);
  await ctas.click();
  await expect(page).toHaveURL(/\/pm-tools-templates\/customize\/\?template=project-charter$/);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await page.getByLabel('Project Name').fill('Community Tool-Library Booking Pilot');
  await page.getByLabel('Purpose').fill('Let residents reserve shared tools online.');
  await page.getByLabel('Scope').fill('One branch for 8 weeks. First action: confirm the reservation-handling process.');
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download charter (.md)' }).click()]);
  const text = fs.readFileSync((await download.path())!, 'utf8');
  expect(text).not.toContain('DRAFT');
  expect(text).toContain('## Purpose\nLet residents reserve shared tools online.');
  expect(text).toContain('First action: confirm the reservation-handling process.');
  await page.getByLabel('I opened the file and found the purpose, scope and first action').check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Your first charter draft is ready' })).toBeVisible();
  const elapsed = Date.now() - started;
  console.log(`guided-integrated-ms ${JSON.stringify({ project: info.project.name, elapsed })}`);
  expect(elapsed).toBeLessThan(600_000);

  await page.getByRole('radio', { name: 'Risk Register' }).check();
  await expect(page.getByText('The guided steps apply to the Project Charter')).toBeVisible();
  await page.getByRole('button', { name: 'Return to Project Charter' }).click();
  await expect(page.getByRole('heading', { name: 'Your first charter draft is ready' })).toBeVisible();
  await page.getByLabel('Scope').fill('');
  await expect(page.getByRole('heading', { name: 'Your first charter draft is ready' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Step 2 of 4: Draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await expect(page.getByLabel('Scope')).toBeFocused();
});

test('only the exact charter result offers the guided journey', async ({ page }) => {
  await page.goto(HOME);
  await page.getByLabel(/Search templates and guides/).fill('charter');
  const results = page.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('link', { name: 'Hybrid Project Charter Template' })).toBeVisible();
  await expect(results.getByRole('link', { name: /^Start guided/ })).toHaveCount(1);
  await expect(results.getByRole('link', { name: /^Start guided/ })).toHaveAttribute('href', '/pm-tools-templates/customize/?template=project-charter');
  await page.getByLabel(/Search templates and guides/).fill('Project Charter Simple');
  await expect(results.getByRole('link').first()).toHaveText(/Project Charter/);
  await expect(results.getByRole('link', { name: /^Start guided/ })).toHaveCount(0);
});

test('editor route is served under the Pages base with working assets and a return link', async ({ page }) => {
  const failures: string[] = [];
  page.on('response', response => { if (response.status() >= 400) failures.push(response.url()); });
  await page.goto(`${HOME}customize/?template=unknown`);
  await expect(page.getByRole('heading', { name: 'Guided link not recognized' })).toBeVisible();
  await expect(page).toHaveTitle('Customize a template · PM Template Library');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toHaveAttribute('href', '#main');
  await skip.press('Enter');
  await expect(page.locator('main#main')).toBeFocused();
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  expect(icon).toBe('/pm-tools-templates/favicon.svg');
  expect((await page.request.get(icon!)).status()).toBe(200);
  expect(failures).toEqual([]);
  await page.getByRole('link', { name: 'Return to the Template Library' }).click();
  await expect(page).toHaveURL(/\/pm-tools-templates\/$/);
  await page.goto(`${HOME}customize/?template=project-charter`);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map(v => v.id)).toEqual([]);
});
