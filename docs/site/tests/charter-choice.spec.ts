import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const base = '/pm-tools-templates/';
const cases = [
  {
    cue: 'small, bounded predictive project',
    id: 'traditional-project-charter-template',
    path: 'domains/planning/project-lifecycle/01-initiation/project-charter/traditional-project-charter-template.md',
    evidence: 'Delegated authority and limits',
    other: 'comprehensive charter with a worked example'
  },
  {
    cue: 'complex initiative',
    id: 'project_charter_template',
    path: 'domains/planning/templates/traditional/Traditional/Process_Groups/Initiating/project_charter_template.md',
    evidence: 'Technical Authority',
    other: 'lean charter for a small'
  }
];

for (const [index, scenario] of cases.entries()) {
  test('choose by scope from catalog, search and guide — ' + scenario.cue, async ({ page }) => {
    const route = base + 'templates/' + scenario.id;
    await page.goto(base);
    const input = page.getByRole('searchbox');
    const filters = { domain: 'Planning', methodology: 'traditional', task: 'Define', complexity: 'advanced' };
    for (const [key, value] of Object.entries(filters)) {
      await page.locator('#' + key + '-filter').selectOption(value);
    }
    const card = page.locator('.template-grid .template-card').filter({ hasText: scenario.cue });
    await expect(card.locator('.template-title a')).toHaveAttribute('href', route);
    await input.fill('project charter');
    const result = page.locator('#search-results .template-card').filter({
      has: page.locator('.template-description:not(.search-snippet)').filter({ hasText: scenario.cue })
    }).locator('.template-title a');
    await expect(result).toHaveAttribute('href', route + '/');
    await result.press('Enter');
    for (const selected of [scenario, cases[1 - index]]) {
      await expect(page).toHaveURL(base + 'templates/' + selected.id + '/');
      await expect(page.locator('article')).toContainText(selected.evidence);
      await expect(page.locator('article')).toContainText('separate sponsor decision');
      await expect(page.locator('article')).not.toContainText('link unavailable');
      await expect(page.getByRole('link', { name: 'View on GitHub' })).toHaveAttribute('href',
        new RegExp('/blob/[a-f0-9]{40}/' + selected.path + '$'));
      await page.getByRole('button', { name: 'Markdown source' }).press('Enter');
      const original = readFileSync(new URL('../../../' + selected.path, import.meta.url));
      await expect(page.locator('pre[aria-label]')).toHaveText(original.toString());
      const downloading = page.waitForEvent('download');
      await page.getByRole('link', { name: /Download original/ }).press('Enter');
      expect(readFileSync(await (await downloading).path()).equals(original)).toBe(true);
      await page.getByRole('button', { name: 'Preview' }).press('Enter');
      await page.getByRole('link', { name: selected.other }).press('Enter');
    }
    await expect(page).toHaveURL(route + '/');
    await page.getByRole('link', { name: 'Back to results' }).press('Enter');
    await expect(result).toBeFocused();
    await expect(input).toHaveValue('project charter');
    for (const [key, value] of Object.entries(filters)) {
      await expect(page.locator('#' + key + '-filter')).toHaveValue(value);
    }
    await page.getByRole('link', { name: 'Choose a template' }).click();
    await expect(page.getByText(/obtain sponsor approval/)).toBeVisible();
    await page.getByRole('listitem').filter({ hasText: scenario.cue }).getByRole('link').click();
    await expect(page).toHaveURL(route + '/');
  });
}
