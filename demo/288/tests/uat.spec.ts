import { test, expect } from '@playwright/test';

async function fillByLabel(page: any, label: string, value: string) { await page.getByLabel(label).fill(value); }

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5181/';

test.describe('UAT - Epic 288 Demo', () => {
  test('Charter flow: edit, save versions, diff, download', async ({ page }) => {
    await page.goto(BASE);
    await page.getByLabel('Template').getByText('Project Charter').click();
    await fillByLabel(page, 'Project Name', 'Demo Charter');
    await fillByLabel(page, 'Sponsor', 'Sponsor X');
    await fillByLabel(page, 'Purpose', 'Demo purpose');
    await fillByLabel(page, 'Scope', 'Demo scope');
    await fillByLabel(page, 'Success Criteria', 'Success X');
    await page.getByLabel('Version name').fill('V1');
    await page.getByRole('button', { name: 'Save Version' }).click();
    await fillByLabel(page, 'Scope', 'Demo scope updated');
    await page.getByLabel('Version name').fill('V2');
    await page.getByRole('button', { name: 'Save Version' }).click();
    await page.getByLabel('Diff A').selectOption({ index: 1 });
    await page.getByLabel('Diff B').selectOption({ index: 2 });
    await page.getByRole('button', { name: 'Show Diff' }).click();
    const [ download ] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download Markdown' }).click(),
    ]);
    const path = await download.path();
    expect(path).toBeTruthy();
  });
});

test('unreadable versions remain untouched, and the draft can still be edited', async ({page}) => {
  await page.goto(BASE);
  await page.evaluate(() => localStorage.setItem('pmtools:demo288:versions:charter','{invalid'));
  await page.reload();
  await page.getByLabel('Project Name').fill('Retained draft');
  await page.getByLabel('Version name').fill('Recovery');
  await page.getByRole('button',{name:'Save Version'}).click();
  await expect(page.getByText('Version not saved.',{exact:false})).toBeVisible();
  await expect(page.getByLabel('Project Name')).toHaveValue('Retained draft');
  expect(await page.evaluate(() => localStorage.getItem('pmtools:demo288:versions:charter'))).toBe('{invalid');
});
test('oversized saved draft is refused before rendering', async ({page}) => {
  await page.goto(BASE);
  await page.evaluate(() => localStorage.setItem('pmtools:demo288:versions:charter', JSON.stringify([{name:'oversized',createdAt:1,data:{projectName:'x'.repeat(25001)}}])));
  await page.reload();
  await expect(page.getByText('Saved versions could not be read.',{exact:false})).toBeVisible();
  await expect(page.getByLabel('Load version').locator('option')).toHaveCount(1);
  await expect(page.getByLabel('Project Name')).toHaveValue('');
});

test('each incomplete stakeholder field renders only its own validation errors through the maximum allowed rows', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('pmtools:demo288:versions:stakeholder', JSON.stringify(
    [3,200].map(count=>({name:`Draft ${count}`,createdAt:count,data:{stakeholders:Array.from({length:count},()=>({}))}}))
  )));
  await page.goto(BASE);
  await page.getByRole('radio',{name:'Stakeholder Plan'}).check();
  for (const count of [3,200]) {
    await page.getByLabel('Load version').selectOption({label:`Draft ${count}`});
    const form=page.locator('form');
    await expect(form.locator('li[role="listitem"]')).toHaveCount(4*count);
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(4*count);
    await expect(form.locator('#field-stakeholders-0-name')).toHaveAttribute('aria-describedby','err-stakeholders-0-name');
    await expect(form.locator('#field-stakeholders-0-contact')).not.toHaveAttribute('aria-describedby',/./);
    await expect(form.locator('#err-stakeholders-0-name')).toHaveCount(1);
    const ids=await form.locator('[id]').evaluateAll(elements=>elements.map(element=>element.id));
    expect(new Set(ids).size).toBe(ids.length);
  }
});
