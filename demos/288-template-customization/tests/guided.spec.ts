import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const GUIDED = '/?template=project-charter';
// Synthetic #103 fixture; no real project or contact data.
const FIXTURE = {
  name: 'Community Tool-Library Booking Pilot',
  purpose: 'Let residents reserve shared tools online so volunteers spend less time on phone bookings.',
  scope: 'Online booking for 40 tools at one branch for 8 weeks. First action: confirm the reservation-handling process with the volunteer lead.'
};

const progress = (page: Page) => page.getByRole('list', { name: 'Progress' });
const current = (page: Page) => progress(page).locator('[aria-current="step"]');

async function fillCharter(page: Page) {
  await page.getByLabel('Project Name').fill(FIXTURE.name);
  await page.getByLabel('Purpose').fill(FIXTURE.purpose);
  await page.getByLabel('Scope').fill(FIXTURE.scope);
}

async function completeJourney(page: Page) {
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download charter (.md)' }).click()]);
  return download;
}

test('valid handoff runs Select → Draft → Review → Download & use and produces a usable file', async ({ page }) => {
  await page.goto(GUIDED);
  await expect(current(page)).toHaveText(/Select/);
  const download = await completeJourney(page);
  expect(download.suggestedFilename()).toBe('charter.md');
  const text = fs.readFileSync((await download.path())!, 'utf8');
  expect(text).not.toContain('DRAFT');
  expect(text).toContain(`# ${FIXTURE.name}`);
  expect(text).toMatch(/## Purpose\n[^\n]*reserve shared tools/);
  expect(text).toMatch(/## Scope\n[^\n]*First action: confirm the reservation-handling process/);
  const finish = page.getByRole('button', { name: 'Finish' });
  await expect(finish).toBeDisabled();
  await page.getByLabel('I opened the file and found the purpose, scope and first action').check();
  await finish.click();
  await expect(page.getByRole('heading', { name: 'Your first charter draft is ready' })).toBeFocused();
  await expect(progress(page).locator('.done')).toHaveCount(4);
  expect(await page.evaluate(() => sessionStorage.getItem('pmtools:guided:v1'))).toBeNull();
});

test('validation messages use the field names people see, not schema jargon', async ({ page }) => {
  await page.goto(GUIDED);
  await expect(page.getByText('Project Name is required.').first()).toBeVisible();
  await expect(page.getByText('Purpose is required.').first()).toBeVisible();
  await expect(page.getByText(/must have required property|projectName:/)).toHaveCount(0);
  await page.getByLabel('Project Name').fill(FIXTURE.name);
  await expect(page.getByText('Project Name is required.')).toHaveCount(0);
});

test('attempting to advance with missing required fields explains and focuses the first invalid field', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await page.getByLabel('Project Name').fill(FIXTURE.name);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Complete the required fields' })).toContainText('Purpose, Scope');
  await expect(page.getByLabel('Purpose')).toBeFocused();
  await expect(current(page)).toHaveText(/Draft/);
  // Clearing a field after review blocks progression rather than producing a silent DRAFT.
  await page.getByLabel('Purpose').fill(FIXTURE.purpose);
  await page.getByLabel('Scope').fill(FIXTURE.scope);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByLabel('Scope').fill('');
  await expect(page.getByText('download would start with a DRAFT warning')).toBeVisible();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  await expect(page.getByLabel('Scope')).toBeFocused();
});

test('Back keeps answers; Restart keeps fields; Reset clears only tutorial progress', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Purpose')).toHaveValue(FIXTURE.purpose);
  await page.getByRole('button', { name: 'Restart guided steps' }).click();
  await expect(current(page)).toHaveText(/Select/);
  await expect(page.getByRole('status').filter({ hasText: 'Restarted' })).toContainText('fields were kept');
  await expect(page.getByLabel('Project Name')).toHaveValue(FIXTURE.name);
  await page.getByLabel('Version name').fill('Kept');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await page.getByRole('button', { name: 'Reset tutorial progress' }).click();
  expect(await page.evaluate(() => sessionStorage.getItem('pmtools:guided:v1'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('pmtools:demo288:versions:charter'))).toContain('Kept');
  await expect(page.getByLabel('Project Name')).toHaveValue(FIXTURE.name);
});

test('reload offers Resume; a later step resumes at Draft when answers were not restored; Restart returns to Select', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByLabel('Version name').fill('Pilot v1');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  expect(JSON.parse((await page.evaluate(() => sessionStorage.getItem('pmtools:guided:v1')))!)).toEqual({ v: 1, template: 'project-charter', step: 'review' });
  const stored = await page.evaluate(() => sessionStorage.getItem('pmtools:guided:v1'));
  expect(stored).not.toContain(FIXTURE.purpose);

  await page.reload();
  await expect(page.getByText('You were on step 3 (Review)')).toBeVisible();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(current(page)).toHaveText(/Draft/);
  await expect(page.getByRole('status').filter({ hasText: 'Resumed' })).toContainText('restore a saved version');

  await page.reload();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await expect(current(page)).toHaveText(/Select/);
});

test('resume at Review is allowed when a saved version restores a valid draft', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByLabel('Version name').fill('Pilot v1');
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.reload();
  await page.getByLabel('Load version').selectOption({ label: 'Pilot v1' });
  await expect(page.getByLabel('Purpose')).toHaveValue(FIXTURE.purpose);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(current(page)).toHaveText(/Review/);
});

for (const [label, query] of [
  ['unknown template', '?template=risk'],
  ['unknown parameter', '?mode=guided'],
  ['wrong-case key', '?Template=project-charter'],
  ['wrong-case value', '?template=Project-Charter'],
  ['duplicate template', '?template=project-charter&template=project-charter'],
  ['extra parameter', '?template=project-charter&next=https://example.com'],
  ['malformed separator', '?template=project-charter&'],
  ['malformed escape', '?template=project-charter%ZZ'],
  ['empty value', '?template=']
] as const) {
  test(`invalid handoff (${label}) shows the chooser and does not start the tutorial`, async ({ page }) => {
    await page.goto(`/${query}`);
    await expect(page.getByRole('heading', { name: 'Guided link not recognized' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Progress' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Start the guided Project Charter' })).toHaveAttribute('href', '?template=project-charter');
    await expect(page.getByRole('link', { name: 'Return to the Template Library' })).toHaveAttribute('href', '../');
    await expect(page.getByRole('radiogroup', { name: 'Template' })).toBeVisible();
  });
}

test('no handoff leaves the existing editor unchanged', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Guided Project Charter' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Guided link not recognized' })).toHaveCount(0);
});

test('switching to another template pauses guidance without losing charter answers', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await page.getByLabel('Project Name').fill(FIXTURE.name);
  await page.getByRole('radio', { name: 'Risk Register' }).check();
  await expect(page.getByText('The guided steps apply to the Project Charter')).toBeVisible();
  await page.getByRole('button', { name: 'Return to Project Charter' }).click();
  await expect(page.getByLabel('Project Name')).toHaveValue(FIXTURE.name);
  await expect(current(page)).toHaveText(/Draft/);
});

test('completed guidance is specific to the downloaded revision and pauses on other templates', async ({ page }) => {
  await page.goto(GUIDED);
  const first = await completeJourney(page);
  const confirmation = page.getByLabel('I opened the file and found the purpose, scope and first action');
  await confirmation.check();
  await page.getByRole('button', { name: 'Finish' }).click();
  const ready = page.getByRole('heading', { name: 'Your first charter draft is ready' });
  await expect(ready).toBeVisible();
  await page.getByRole('radio', { name: 'Risk Register' }).check();
  await expect(page.getByRole('status').filter({ hasText: 'Guided Project Charter paused' })).toBeVisible();
  await expect(ready).toHaveCount(0);
  await page.getByRole('button', { name: 'Return to Project Charter' }).click();
  await expect(ready).toBeVisible();

  const purpose = page.getByLabel('Purpose');
  await purpose.fill('');
  await expect(purpose).toBeFocused();
  await expect(ready).toHaveCount(0);
  await expect(page.getByText('The earlier download does not contain your current changes.')).toBeVisible();
  await expect(current(page)).toHaveText(/Draft/);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await expect(page.getByRole('alert')).toContainText('Purpose');
  expect(fs.readFileSync((await first.path())!, 'utf8')).toContain(FIXTURE.purpose);
  const revised = 'Revised purpose: verify walk-up booking.';
  await purpose.fill(revised);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  await expect(confirmation).toBeDisabled();
  const [newDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download charter (.md)' }).click()]);
  expect(fs.readFileSync((await newDownload.path())!, 'utf8')).toContain(revised);
  await confirmation.check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(ready).toBeVisible();
});

test('blocked session storage shows a notice and the journey still completes in memory', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Denied', 'SecurityError'); } });
  });
  await page.goto(GUIDED);
  await expect(page.getByText('Progress cannot be kept in this browser tab')).toBeVisible();
  const download = await completeJourney(page);
  expect(fs.readFileSync((await download.path())!, 'utf8')).toContain(FIXTURE.name);
});

test('malformed stored progress is ignored with a notice', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('pmtools:guided:v1', '{"v":9,"step":"download"}'));
  await page.goto(GUIDED);
  await expect(page.getByText('Progress cannot be kept')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  await expect(current(page)).toHaveText(/Select/);
});

test('copy fallback and manual Markdown are available when download is blocked', async ({ page, context, browserName }) => {
  // Clipboard permission names are Chromium-only; WebKit and Firefox allow writeText from the click itself.
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedText', { value: copied });
    navigator.clipboard.writeText = async (text: string) => {
      await write(text);
      copied.push(text);
    };
  });
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) throw new DOMException('Denied', 'SecurityError');
      click.call(this);
    };
  });
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  await page.getByRole('button', { name: 'Download charter (.md)' }).click();
  await expect(page.getByRole('alert')).toContainText('The Markdown download could not start');
  await page.getByRole('button', { name: 'Copy Markdown' }).click();
  await expect(page.getByText('Markdown copied for recovery.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __copiedText: string[] }).__copiedText.join('\n'))).toContain(FIXTURE.scope);
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(FIXTURE.scope);
  await page.getByText('Show Markdown to copy manually').click();
  await expect(page.getByLabel('Charter Markdown')).toHaveValue(new RegExp(FIXTURE.name));
  await expect(page.getByLabel('I opened the file and found the purpose, scope and first action')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Finish' })).toBeDisabled();
});

test('changing the draft after download requires a fresh valid download and confirmation', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).click();
  await fillCharter(page);
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByRole('button', { name: 'Next: Download & use' }).click();
  const download = page.getByRole('button', { name: 'Download charter (.md)' });
  const confirmation = page.getByLabel('I opened the file and found the purpose, scope and first action');
  const finish = page.getByRole('button', { name: 'Finish' });
  await Promise.all([page.waitForEvent('download'), download.click()]);
  await confirmation.check();
  await expect(finish).toBeEnabled();

  await page.getByLabel('Project Name').fill('');
  await expect(download).toBeDisabled();
  await expect(finish).toBeDisabled();
  await page.getByLabel('Project Name').fill('Revised project');
  await expect(confirmation).toBeDisabled();
  const [artifact] = await Promise.all([page.waitForEvent('download'), download.click()]);
  expect(fs.readFileSync((await artifact.path())!, 'utf8')).toContain('Revised project');
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await expect(finish).toBeEnabled();
});

test('keyboard-only journey with visible step state and announcements', async ({ page }) => {
  await page.goto(GUIDED);
  await page.getByRole('button', { name: 'Start drafting' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Step 2 of 4: Draft' })).toBeFocused();
  await expect(page.locator('.guided-status')).toHaveText('Step 2 of 4: Draft');
  await expect(current(page)).toContainText('(current step)');
  await expect(progress(page).locator('li').first()).toContainText('(completed)');
  await page.getByLabel('Project Name').focus();
  await page.keyboard.type(FIXTURE.name);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type(FIXTURE.purpose);
  await page.keyboard.press('Tab');
  await page.keyboard.type(FIXTURE.scope);
  await page.getByRole('button', { name: 'Next: Review' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Step 3 of 4: Review' })).toBeFocused();
});

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
  test(`guided steps are accessible without overflow at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(GUIDED);
    for (const advance of ['Start drafting', null]) {
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map(v => v.id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (advance) await page.getByRole('button', { name: advance }).click();
    }
  });
}

test('200% zoom keeps the guided steps usable without horizontal overflow', async ({ page }) => {
  // Approximates 200% text zoom: half-size viewport plus doubled root font size (CSS emulation, not browser zoom).
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto(GUIDED);
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.getByRole('button', { name: 'Start drafting' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('scripted guided journey completes well under the 600-second protocol limit', async ({ page }) => {
  const started = Date.now();
  await page.goto(GUIDED);
  const download = await completeJourney(page);
  expect(fs.readFileSync((await download.path())!, 'utf8')).toContain('First action');
  await page.getByLabel('I opened the file and found the purpose, scope and first action').check();
  await page.getByRole('button', { name: 'Finish' }).click();
  const elapsed = Date.now() - started;
  console.log(`guided-scripted-ms ${elapsed}`);
  // Scripted (machine) timing only; human timing is measured in the five-user protocol (#1563).
  expect(elapsed).toBeLessThan(600_000);
});

test('restoring the same text after an edit still requires a new download', async ({ page }) => {
  await page.goto(GUIDED);
  const file = await completeJourney(page);
  expect(fs.readFileSync((await file.path())!, 'utf8')).toContain(FIXTURE.purpose);
  const confirmation = page.getByRole('checkbox');
  await confirmation.check();
  const purpose = page.getByRole('textbox', { name: 'Purpose *' });
  await purpose.fill(FIXTURE.purpose + ' ');
  await purpose.fill(FIXTURE.purpose);
  await expect(confirmation).not.toBeChecked();
  await expect(confirmation).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Finish' })).toBeDisabled();
});
