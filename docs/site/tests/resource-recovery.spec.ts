import {test, expect} from '@playwright/test';

const home = '/pm-tools-templates/';
for (const [query, path] of [
  ['project charter','project-charter-simple.md'],
  ['stakeholder register','stakeholder-register-simple.md'],
  ['risk register','risk-register-simple.md'],
  ['weekly status report','status-report-simple.md'],
  ['sprint planning','sprint_planning_template/']
]) {
  test('Starter recovery for ' + query, async ({page}) => {
    await page.goto(home);
    const input = page.getByRole('searchbox');
    await input.fill(query);
    await page.locator('#complexity-filter').selectOption('starter');
    const alternatives = page.getByRole('complementary',{name:'Search alternatives'});
    await expect(alternatives.locator('a[href$="'+path+'"]')).toHaveCount(1);
    await expect(alternatives).toContainText('Complexity (starter)');
    await expect(page.getByText('Open the beginner kit')).toBeVisible();
    await alternatives.getByRole('button',{name:'Search all resources'}).press('Enter');
    await expect(input).toHaveValue(query);
    await expect(input).toBeFocused();
    await expect(page.locator('#complexity-filter')).toHaveValue('all');
    await expect(page.locator('#search-results li').first()).toBeVisible();
  });
}
test('Measurement reporting keeps related destinations separate', async ({page}) => {
  await page.goto(home);
  await page.locator('#domain-filter').selectOption('Measurement');
  await page.locator('#task-filter').selectOption('Report');
  for (const query of ['', 'weekly status report']) {
    await page.getByRole('searchbox').fill(query);
    for (const id of ['status-report-template','project-dashboard-template']) {
      await expect(page.locator('aside a[href$="/'+id+'/"]')).toBeVisible();
      await expect(page.locator('#search-results a[href$="/'+id+'/"]')).toHaveCount(0);
    }
  }
});
test('pointer returns to the unfiltered risk result twice', async ({page}) => {
  await page.goto(home);
  const input = page.getByRole('searchbox');
  await input.fill('risk register');
  const link = page.locator('#search-results .template-title a[href$="/risk-register-template/"]');
  for (let i=0;i<2;i++) {
    await link.click();
    await page.getByRole('link',{name:'Back to results'}).click();
    await expect(input).toHaveValue('risk register');
    await expect(link).toBeFocused();
  }
});

test('ordinary goals expose charter choices before opening a result', async ({ page }) => {
  await page.goto(home);
  for (const goal of ['first discussion', 'small bounded predictive project', 'delegated spending and governance boards']) {
    await page.getByRole('searchbox').fill(goal);
    const region = page.getByRole('complementary', {name:'Search alternatives'});
    await expect(region.getByRole('link', {name:/first discussion/})).toHaveAttribute('href', /project-charter-simple.md$/);
    await expect(region.getByRole('link', {name:/Lean charter/})).toHaveAttribute('href', /traditional-project-charter-template\/$/);
    await expect(region.getByRole('link', {name:/Comprehensive charter/})).toHaveAttribute('href', /project_charter_template\/$/);
    await expect(region.getByRole('button')).toHaveCount(0);
  }
});
