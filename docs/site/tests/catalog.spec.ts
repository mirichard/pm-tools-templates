import fs from 'node:fs';
import { test, expect } from '@playwright/test';

type Card = {
  id: string; path: string; canonical_path?: string; description: string;
  methodology: string; domain: string; task: string; complexity: string;
};
const catalog: Card[] = JSON.parse(fs.readFileSync(new URL('../../../templates/templates.json', import.meta.url), 'utf8')).templates;
const home = '/pm-tools-templates/';

test('all catalog identities, descriptions and original bytes match the built site', async ({ page, request }) => {
  await page.goto(home);
  await expect(page.getByRole('status')).toHaveText(`${catalog.length} of ${catalog.length} templates`);
  const cards = page.locator('.template-grid .template-card');
  const actual = await cards.evaluateAll(nodes => nodes.map(node => [
    node.getAttribute('data-id'), node.getAttribute('data-path'), node.querySelector('.template-description')?.textContent
  ]));
  expect(actual).toEqual(catalog.map(c => [c.id, c.canonical_path || c.path, c.description]));
  for (const card of catalog) {
    // Retry transport resets only. Every HTTP status and byte comparison remains mandatory.
    const response = await request.get(home + 'downloads/' + card.id + '.md', { maxRetries: 2 });
    expect(response.status(), card.id).toBe(200);
    const source = fs.readFileSync(new URL('../../../' + (card.canonical_path || card.path), import.meta.url));
    expect((await response.body()).equals(source), card.id).toBe(true);
    await response.dispose();
  }
});

test('keyboard facets select an exact set, include Universal, handle empty and reset', async ({ page }) => {
  await page.goto(home);
  const ids = () => page.locator('.template-grid .template-card').evaluateAll(cards => cards.map(c => c.getAttribute('data-id')));
  const method = page.locator('#methodology-filter');
  await method.selectOption('agile');
  await expect.poll(ids).toEqual(catalog.filter(c => c.methodology === 'agile').map(c => c.id));
  const universal = page.getByLabel(/Include Universal/);
  await universal.focus();
  await page.keyboard.press('Space');
  expect(await ids()).toEqual(catalog.filter(c => ['agile','universal'].includes(c.methodology)).map(c => c.id));
  await page.locator('#domain-filter').selectOption('Uncertainty');
  await page.locator('#task-filter').selectOption('Manage risk');
  await page.locator('#complexity-filter').selectOption('advanced');
  const expected = catalog.filter(c => ['agile','universal'].includes(c.methodology) && c.domain === 'Uncertainty' &&
    c.task === 'Manage risk' && c.complexity === 'advanced');
  expect(expected.length).toBeGreaterThan(0);
  expect(await ids()).toEqual(expected.map(c => c.id));
  await page.getByRole('searchbox').fill('risk register');
  await expect(page.locator('#search-results a').first()).toHaveAttribute('href', home + 'templates/risk-register-template/');
  await page.locator('#domain-filter').selectOption('Team');
  await expect(page.getByText(/No results for/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).press('Enter');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(page.locator('.template-grid .template-card')).toHaveCount(catalog.length);
  await expect(universal).not.toBeChecked();
});

test('all five golden searches return the intended artifact among the first three', async ({ page }) => {
  await page.goto(home);
  for (const [query, id] of [
    ['project charter','project_charter_template'], ['stakeholder register','stakeholder-register-template'],
    ['risk register','risk-register-template'], ['weekly status report','status-report-template'],
    ['sprint planning','sprint_planning_template']
  ]) {
    await page.getByRole('searchbox').fill(query);
    await expect(page.getByRole('status')).toContainText('for “' + query + '”');
    const urls = await page.locator('#search-results .template-title a').evaluateAll(nodes => nodes.slice(0,3).map(n => n.getAttribute('href')));
    console.log(query, urls);
    expect(urls).toContain(home + 'templates/' + id + '/');
    if (query === 'risk register') {
      expect(urls[0]).toMatch(/\/quick-start-kits\/first-time-pm-starter\/risk-register-simple\.md$/);
      expect(urls[1]).toBe(home + 'templates/risk-register-template/');
    }
  }
});

test('early facet choices survive React hydration', async ({page})=>{
  let allow!:()=>void;
  const ready = new Promise<void>(resolve=>{allow=resolve;});
  await page.route('**/assets/*.js',async route=>{await ready;await route.continue();});
  await page.goto('/pm-tools-templates/',{waitUntil:'domcontentloaded'});
  await page.locator('#task-filter').selectOption('Manage risk');
  await page.locator('#domain-filter').selectOption('Uncertainty');
  await page.locator('#complexity-filter').selectOption('advanced');
  await page.getByRole('checkbox').check();
  await page.locator('#methodology-filter').selectOption('agile');
  allow();
  await expect(page.locator('.template-grid .template-card[data-id="sprint_planning_template"]')).toHaveCount(0);
  await expect(page.locator('.template-grid .template-card[data-id="risk-register-template"]')).toBeVisible();
  await expect(page.locator('#complexity-filter')).toHaveValue('advanced');
  await expect(page.locator('#domain-filter')).toHaveValue('Uncertainty');
  await expect(page.getByRole('checkbox')).toBeChecked();
  await expect(page.locator('#task-filter')).toHaveValue('Manage risk');
});
