import { test, expect, type Page } from '@playwright/test';

test('switching templates preserves the current draft', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Project Name').fill('Retain this draft');
  await page.getByRole('radio', { name: 'Sprint Planning' }).check();
  await page.getByRole('radio', { name: 'Project Charter' }).check();
  await expect(page.getByLabel('Project Name')).toHaveValue('Retain this draft');
});

test('Sprint goals support typed list editing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Sprint Planning' }).check();
  await page.getByRole('button', { name: 'Add goals item', exact: true }).click();
  await page.getByLabel('goals 1', { exact: true }).fill('Demonstrate the workflow');
  await expect(page.getByRole('region', { name: 'Live Preview' })).toContainText('Demonstrate the workflow');
});

test('malformed storage cannot crash or be silently overwritten', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pmtools:demo288:versions:charter', '{broken'));
  await page.goto('/');
  await expect(page.getByRole('alert').filter({ hasText: 'Saved versions' })).toBeVisible();
  await page.getByLabel('Version name').fill('Must not overwrite');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('pmtools:demo288:versions:charter'))).toBe('{broken');
});

test('failed saves provide recovery guidance without losing the draft', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  await page.goto('/');
  await page.getByLabel('Project Name').fill('Recoverable');
  await page.getByLabel('Version name').fill('V1');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'not saved' })).toBeVisible();
  await expect(page.getByLabel('Project Name')).toHaveValue('Recoverable');
});

const cases = [
  { key: 'charter', radio: 'Project Charter', fields: { 'Project Name': 'Community Review', Purpose: 'Review access', Scope: 'Three services' }, expected: ['# Community Review', 'Review access', 'Three services'] },
  { key: 'risk', radio: 'Risk Register', add: 'risks', fields: { Description: 'Records delayed', Probability: '0.4', impact: 'High', Owner: 'PM' }, expected: ['# Risk Register', 'Records delayed', '40%', 'High', 'PM'] },
  { key: 'stakeholder', radio: 'Stakeholder Plan', add: 'stakeholders', fields: { name: 'Director', role: 'Sponsor', frequency: 'Weekly', channel: 'Email' }, expected: ['# Stakeholder Communication Plan', 'Director', 'Sponsor', 'Weekly', 'Email'] },
  { key: 'sprint', radio: 'Sprint Planning', fields: { sprintName: 'First iteration', startDate: '10/05/2026', endDate: '10/23/2026' }, expected: ['# Sprint: First iteration', '10/05/2026', '10/23/2026'] },
  { key: 'executive', radio: 'Executive Status', fields: { 'Reporting Period': 'September', 'Overall Health': 'Green', Highlights: 'Review completed' }, expected: ['# Executive Status Report', 'September', 'Green', 'Review completed'] },
];

for (const scenario of cases) {
  test(`${scenario.key}: populated export and named version survive reload with isolation`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('radio', { name: scenario.radio, exact: true }).check();
    if (scenario.add) await page.getByRole('button', { name: `Add ${scenario.add} item`, exact: true }).click();
    for (const [label, value] of Object.entries(scenario.fields)) {
      const field = page.locator('form').getByLabel(label, { exact: false });
      if (['impact', 'frequency', 'channel', 'Overall Health'].includes(label)) await field.selectOption(value!);
      else await field.fill(value!);
    }
    await page.getByLabel('Version name').fill('Baseline');
    await page.getByRole('button', { name: 'Save Version', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Version saved in this browser.');
    const before = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    const download = await before;
    const { readFile } = await import('node:fs/promises');
    const text = await readFile((await download.path())!, 'utf8');
    expect(download.suggestedFilename()).toBe(`${scenario.key}.md`);
    for (const fragment of scenario.expected) expect(text).toContain(fragment);
    expect(text).not.toContain('DRAFT');
    await page.reload();
    await page.getByRole('radio', { name: scenario.radio, exact: true }).check();
    await page.getByLabel('Load version').selectOption({ label: 'Baseline' });
    const after = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    expect(await readFile((await (await after).path())!, 'utf8')).toBe(text);
    await page.getByRole('radio', { name: scenario.key === 'charter' ? 'Executive Status' : 'Project Charter', exact: true }).check();
    await expect(page.getByLabel('Load version').locator('option')).toHaveCount(1);
  });
}

test('loading an incomplete saved version recomputes validation and labels export as draft', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pmtools:demo288:versions:charter', JSON.stringify([{ name: 'Incomplete', data: { projectName: 'Draft only' }, createdAt: 1 }])));
  await page.goto('/');
  await page.getByLabel('Purpose').fill('Complete purpose');
  await page.getByLabel('Scope', { exact: false }).fill('Complete scope');
  page.once('dialog', dialog => dialog.accept());
  await page.getByLabel('Load version').selectOption({ label: 'Incomplete' });
  await expect(page.getByLabel('Purpose')).toHaveAttribute('aria-invalid', 'true');
  const result = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Markdown' }).click();
  const { readFile } = await import('node:fs/promises');
  expect(await readFile((await (await result).path())!, 'utf8')).toContain('DRAFT');
});

for (const stored of ['{}', '[null]', '[{"name":"Bad","createdAt":1,"data":{"goals":"not an array"}}]']) {
  test(`invalid saved data is rejected: ${stored}`, async ({ page }) => {
    await page.addInitScript(raw => localStorage.setItem('pmtools:demo288:versions:sprint', raw), stored);
    await page.goto('/');
    await page.getByRole('radio', { name: 'Sprint Planning' }).check();
    await expect(page.getByRole('alert').filter({ hasText: 'Saved versions' })).toBeVisible();
    await expect(page.getByLabel('Load version').locator('option')).toHaveCount(1);
  });
}

test('unavailable storage leaves editing and export usable', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new DOMException('Denied', 'SecurityError'); }; });
  await page.goto('/');
  await expect(page.getByRole('alert').filter({ hasText: 'Saved versions' })).toBeVisible();
  await page.getByLabel('Project Name').fill('Offline draft');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Markdown' }).click();
  expect((await download).suggestedFilename()).toBe('charter.md');
});

test('list item removal and numeric values remain typed in saved data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Sprint Planning' }).check();
  await page.getByRole('button', { name: 'Add goals item', exact: true }).click();
  await page.getByLabel('goals 1', { exact: true }).fill('Retained goal');
  await page.getByRole('button', { name: 'Add goals item', exact: true }).click();
  await page.getByRole('button', { name: 'Remove last goals item', exact: true }).click();
  await page.getByRole('button', { name: 'Add stories item', exact: true }).click();
  await page.getByLabel('title').fill('Deliver increment');
  await page.getByLabel('estimate').fill('3');
  await page.getByLabel('Version name').fill('Typed');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pmtools:demo288:versions:sprint')!));
  expect(stored[0].data.goals).toEqual(['Retained goal']);
  expect(stored[0].data.stories[0].estimate).toBe(3);
});

test('canceling a load retains edits and retry recovers a failed save', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Project Name').fill('Saved');
  await page.getByLabel('Version name').fill('V1');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await page.getByLabel('Project Name').fill('Edited');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByLabel('Load version').selectOption({ label: 'V1' });
  await expect(page.getByLabel('Project Name')).toHaveValue('Edited');
  // Simulate corruption after initial load; a later save must re-read, not overwrite.
  await page.evaluate(() => localStorage.setItem('pmtools:demo288:versions:charter', '{broken'));
  await page.getByLabel('Version name').fill('V2');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not saved');
  expect(await page.evaluate(() => localStorage.getItem('pmtools:demo288:versions:charter'))).toBe('{broken');
  // Simulate explicit external repair; the application never clears it automatically.
  await page.evaluate(() => localStorage.setItem('pmtools:demo288:versions:charter', '[]'));
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Version saved');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Markdown' }).click();
  const { readFile } = await import('node:fs/promises');
  expect(await readFile((await (await pending).path())!, 'utf8')).toContain('# Edited');
});

test('oversized restored drafts are rejected without changing saved storage', async ({ page }) => {
  const raw = JSON.stringify([{ name: 'Oversized', data: { projectName: 'x'.repeat(25001) }, createdAt: 1 }]);
  await page.addInitScript(saved => localStorage.setItem('pmtools:demo288:versions:charter', saved), raw);
  await page.goto('/');
  await expect(page.getByRole('alert').filter({ hasText: 'Saved versions' })).toBeVisible();
  await page.getByLabel('Project Name').fill('Recovery draft');
  await page.getByLabel('Version name').fill('New draft');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('pmtools:demo288:versions:charter'))).toBe(raw);
  await expect(page.getByLabel('Project Name')).toHaveValue('Recovery draft');
});

test('oversized edits retain previous content and explain refusal', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Project Name').fill('Previous draft');
  await page.getByLabel('Project Name').fill('x'.repeat(25001));
  await expect(page.getByRole('alert').filter({ hasText: 'Previous draft retained' })).toBeVisible();
  await expect(page.getByLabel('Project Name')).toHaveValue('Previous draft');
  await page.getByLabel('Project Name').fill('Valid edit');
  await expect(page.getByLabel('Project Name')).toHaveValue('Valid edit');
});

test('required progress follows edits, even when a prior review attempt failed', async ({ page }) => {
  await page.goto('/?template=project-charter');
  await page.getByText('Start drafting').click();
  await page.getByText('Next: Review').click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Project Name, Purpose, Scope');
  await page.getByLabel('Project Name').fill('Pilot');
  await page.getByLabel('Scope').fill('Check access');
  await page.getByLabel('Purpose').fill('  ');
  await expect(alert).toHaveText('Complete the required fields before reviewing: Purpose.');
  await page.getByLabel('Purpose').fill('Assess access');
  await expect(alert).toHaveCount(0);
  await expect(page.locator('#editor-h')).toContainText('100%');
  await page.getByText('Next: Review').click();
  await page.getByLabel('Scope').fill('');
  await expect(page.getByRole('region', { name: 'Live Preview' })).toContainText('DRAFT');
  await page.getByLabel('Scope').fill('Check access');
  await expect(page.getByRole('region', { name: 'Live Preview' })).not.toContainText('DRAFT');
});

// Keep unrelated downloads in separate browser contexts. A burst of files
// can trigger the browser's automatic download protection.
async function draftChecks(page: Page) {
  const { readFile } = await import('node:fs/promises');
  const verify = async (valid: boolean, fragment?: string) => {
    const progress = page.locator('#editor-h');
    const preview = page.getByRole('region', { name: 'Live Preview' });
    if (valid) await expect(progress).toContainText('100%');
    else await expect(progress).not.toContainText('100%');
    if (fragment) await expect(preview).toContainText(fragment);
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    const output = await readFile((await (await pending).path())!, 'utf8');
    expect(output.startsWith('> DRAFT')).toBe(!valid);
    if (fragment) expect(output).toContain(fragment);
  };
  const field = (key: string) => page.locator('#field-' + key);
  const second = async (key: string) => {
    await field(key + '-add').click();
    await verify(false);
    await page.getByRole('button', { name: 'Remove last ' + key + ' item' }).click();
    await verify(true);
  };
  await page.goto('/');
  return { field, verify, second };
}

test('risk progress requires complete rows and nonblank descriptions', async ({ page }) => {
  const { field, verify, second } = await draftChecks(page);
  await page.getByLabel('Risk Register').check();
  await field('risks-add').click();
  await expect(page.locator('form [aria-invalid=true]')).toHaveCount(3);
  await verify(false);
  await field('risks-0-description').fill('  ');
  await field('risks-0-impact').selectOption('High');
  await field('risks-0-probability').fill('0');
  await verify(false);
  await field('risks-0-description').fill('Access delayed');
  await field('risks-0-probability').fill('0.25');
  await second('risks');
});

test('risk probabilities preserve precision at the range boundaries', async ({ page }) => {
  const { field, verify } = await draftChecks(page);
  await page.getByLabel('Risk Register').check();
  await field('risks-add').click();
  await field('risks-0-description').fill('Access delayed');
  await field('risks-0-impact').selectOption('High');
  for (const [input, expected] of [['0', '0%'], ['0.004', '0.4%'], ['0.996', '99.6%'], ['1', '100%'], ['-1', '-1 (outside'], ['1.01', '1.01 (outside']]) {
    await field('risks-0-probability').fill(input);
    await verify(!expected.includes('outside'), expected);
  }
  await field('risks-0-probability').fill('0.25');
  await verify(true, '25%');
});

test('stakeholder progress requires names and roles on each row', async ({ page }) => {
  const { field, verify, second } = await draftChecks(page);
  await page.getByLabel('Stakeholder Plan').check();
  await field('stakeholders-add').click();
  await expect(page.locator('form [aria-invalid=true]')).toHaveCount(4);
  await field('stakeholders-0-name').fill('  ');
  await field('stakeholders-0-role').fill('  ');
  await field('stakeholders-0-frequency').selectOption('Weekly');
  await field('stakeholders-0-channel').selectOption('Email');
  await expect(page.locator('form [aria-invalid=true]')).toHaveCount(2);
  await verify(false);
  await field('stakeholders-0-name').fill('Sam');
  await field('stakeholders-0-role').fill('Lead');
  await second('stakeholders');
});

test('sprint progress validates dates and optional estimates', async ({ page }) => {
  const { field, verify, second } = await draftChecks(page);
  await page.getByLabel('Sprint Planning').check();
  await field('sprintName').fill('Pilot');
  await field('startDate').fill('2028-02-29');
  await field('endDate').fill('2028-02-28');
  await verify(false);
  await field('endDate').fill('2028-02-30');
  await verify(false);
  await field('endDate').fill('2028-03-01');
  await field('stories-add').click();
  await field('stories-0-title').fill(' ');
  await verify(false);
  await field('stories-0-title').fill('Provision accounts');
  await field('stories-0-estimate').fill('-2');
  await verify(false);
  await field('stories-0-estimate').clear();
  await second('stories');
});

test('executive progress requires period and permits cleared optional selections', async ({ page }) => {
  const { field, verify } = await draftChecks(page);
  await page.getByLabel('Executive Status').check();
  await field('overallHealth').selectOption('Green');
  await field('reportingPeriod').fill('  ');
  await verify(false);
  await field('reportingPeriod').fill('March');
  await field('budget').selectOption('At Risk');
  await field('budget').selectOption('');
  await verify(true, 'March');
});

test('table fields preserve literal separators and backslashes in editable exports', async () => {
  const { toMarkdown } = await import('../src/utils/templates');
  const raw = 'East | West \\ pilot';
  const escaped = 'East \\| West \\\\ pilot';
  expect(toMarkdown('risk', { risks: [{ description: raw, probability: 0.004 }] })).toContain('| ' + escaped + ' | 0.4% |');
  expect(toMarkdown('stakeholder', { stakeholders: [{ role: raw, contact: 'Ops' }] })).toContain('| ' + escaped + ' | Ops |');
  expect(toMarkdown('sprint', { stories: [{ title: raw, estimate: 2 }] })).toContain('| ' + escaped + ' | 2 |');
});
