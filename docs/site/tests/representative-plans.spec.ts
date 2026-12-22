import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';

const home = '/pm-tools-templates/';
const plans = [
  {
    query: 'sprint planning', domain: 'Delivery', id: 'sprint_planning_template',
    file: 'domains/delivery/templates/agile/sprint_planning_template.md',
    cells: ['US-101', 'TECH-015', '128'], detail: 'Developers forecast 23 points',
    related: 'Product Backlog Template', target: 'product_backlog_template'
  },
  {
    query: 'risk register', domain: 'Uncertainty', id: 'risk-register-template',
    file: 'domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md',
    cells: ['Threat', 'Opportunity', 'L × M = 2', 'M × M = 4'], detail: 'Residual exposure',
    related: 'Risk Management Plan Template', target: 'risk-management-plan-template'
  },
  {
    query: 'stakeholder register', domain: 'Stakeholder', id: 'stakeholder-register-template',
    file: 'domains/stakeholder/project-lifecycle/01-initiation/stakeholder-analysis/stakeholder-register-template.md',
    cells: ['S01', 'S02', 'Pilot lead', 'Training lead'], detail: 'Decision authority',
    related: 'Enterprise Stakeholder Analysis Template', target: 'enterprise-stakeholder-analysis-template'
  }
];

for (const plan of plans) {
  test('open, save, edit and return to ' + plan.query, async ({ page }, info) => {
    await page.goto(home);
    const search = page.getByRole('searchbox');
    const domain = page.locator('#domain-filter');
    await search.fill(plan.query);
    await domain.selectOption({ label: plan.domain });
    const path = home + 'templates/' + plan.id + '/';
    const link = page.locator('#search-results a[href="' + path + '"]');
    const card = page.locator('#search-results li').filter({ has: page.locator('a[href="' + path + '"]') });
    await expect(page.getByRole('status')).toContainText('for “' + plan.query + '”');
    await card.getByRole('button', { name: /^Add .* to favorites$/ }).press('Enter');
    const remove = card.getByRole('button', { name: /^Remove .* from favorites$/ });
    await expect(remove).toHaveAttribute('aria-pressed', 'true');
    await link.press('Enter');
    await expect(page).toHaveURL(new RegExp(path + '$'));
    const preview = page.locator('article.readable-preview');
    await expect(preview).toContainText(plan.detail);
    await expect(preview).not.toContainText('(link unavailable)');
    for (const name of plan.cells) {
      await expect(preview.getByRole('cell', { name, exact: true }).first()).toBeVisible();
    }
    await expect(preview.locator('details')).toContainText('Template metadata');
    const source = page.getByRole('link', { name: 'View on GitHub' });
    expect(await source.getAttribute('href')).toMatch(new RegExp('/blob/[0-9a-f]{40}/' + plan.file + '$'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).analyze();
    expect(audit.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);

    const original = readFileSync('../../' + plan.file);
    await page.getByRole('button', { name: 'Markdown source' }).press('Enter');
    await expect(page.locator('pre[aria-label]')).toHaveText(original.toString());
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: /Download original/ }).press('Enter');
    const file = info.outputPath(plan.id + '.md');
    await (await download).saveAs(file);
    const copy = readFileSync(file);
    expect(copy.equals(original)).toBe(true);
    const revision = copy.toString().replace(plan.cells[0], 'Edited fictional record');
    expect(revision).not.toBe(copy.toString());
    writeFileSync(file, revision);
    expect(readFileSync(file, 'utf8')).toBe(revision);

    await page.getByRole('button', { name: 'Preview' }).press('Enter');
    await preview.getByRole('link', { name: plan.related, exact: true }).press('Enter');
    await expect(page).toHaveURL(new RegExp('/templates/' + plan.target + '/$'));
    await page.getByRole('link', { name: 'Back to results' }).press('Enter');
    await expect(link).toBeFocused();
    await expect(search).toHaveValue(plan.query);
    await expect(domain.locator('option:checked')).toHaveText(plan.domain);
    await remove.press('Space');
    await expect(card.getByRole('button', { name: /^Add .* to favorites$/ })).toBeFocused();
  });
}
