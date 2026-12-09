import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

// Variables for the agent (0.4.3, D-158): the `env` blocks of Claude Code's settings files.

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function openVariables(page: Page) {
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment variables' })
    .click();
}

/** Null until the file is there and whole. */
function settingsOf(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}
const effective = (page: Page) => page.getByRole('list', { name: 'What a new session gets' });
const effectiveRow = (page: Page, name: string) =>
  effective(page).getByRole('listitem').filter({ hasText: name });

async function add(page: Page, level: string, name: string, value: string) {
  await page.getByRole('radiogroup', { name: 'Settings file' }).getByText(level).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Value', exact: true }).fill(value);
  await page.getByRole('button', { name: 'Add' }).click();
}

test('a variable goes into the chosen settings file and shows where it comes from', async () => {
  const folder = harness.folder('project');
  mkdirSync(path.join(folder, '.claude'), { recursive: true });
  writeFileSync(path.join(folder, '.claude', 'settings.local.json'), '{"model":"haiku"}\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openVariables(page);

  await add(page, 'Local', 'FIDGET_E2E', 'from-local');
  const local = path.join(folder, '.claude', 'settings.local.json');
  // The rest of the file stays as it was.
  await expect
    .poll(() => settingsOf(local))
    .toEqual({
      model: 'haiku',
      env: { FIDGET_E2E: 'from-local' },
    });
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('from-local');
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('Local');

  // The same name in the global file is weaker: the local value still wins.
  await add(page, 'Global', 'FIDGET_E2E', 'from-global');
  const global = path.join(harness.root, 'claude-config', 'settings.json');
  await expect.poll(() => settingsOf(global)).toEqual({ env: { FIDGET_E2E: 'from-global' } });
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('from-local');
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('over Global');

  // Removing the local one lets the global value through.
  await page.getByRole('radiogroup', { name: 'Settings file' }).getByText('Local').click();
  await page.getByRole('button', { name: 'Remove FIDGET_E2E' }).click();
  await expect.poll(() => settingsOf(local)).toEqual({ model: 'haiku' });
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('from-global');
  await expect(effectiveRow(page, 'FIDGET_E2E')).toContainText('Global');
  await app.close();
});

test('settings win over the environment the CLI starts with', async () => {
  const app = await launch(harness, { env: { FIDGET_E2E_SHELL: 'from-shell' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openVariables(page);

  await expect(effectiveRow(page, 'FIDGET_E2E_SHELL')).toContainText('from-shell');
  await expect(effectiveRow(page, 'FIDGET_E2E_SHELL')).toContainText('Environment');
  await add(page, 'Project', 'FIDGET_E2E_SHELL', 'from-project');
  await expect(effectiveRow(page, 'FIDGET_E2E_SHELL')).toContainText('from-project');
  await expect(effectiveRow(page, 'FIDGET_E2E_SHELL')).toContainText('over Environment');
  await app.close();
});

test('edits a value in place and hides secrets until asked', async () => {
  const app = await launch(harness);
  const folder = harness.folder('project');
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openVariables(page);

  await add(page, 'Local', 'MY_API_TOKEN', 'secret-value');
  const field = page.getByRole('textbox', { name: 'Value of MY_API_TOKEN' });
  await expect(field).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show MY_API_TOKEN' }).first().click();
  await expect(field).toHaveAttribute('type', 'text');
  await expect(effectiveRow(page, 'MY_API_TOKEN')).not.toContainText('secret-value');

  await field.fill('new-value');
  await field.press('Enter');
  const local = path.join(folder, '.claude', 'settings.local.json');
  await expect.poll(() => settingsOf(local)).toEqual({ env: { MY_API_TOKEN: 'new-value' } });
  await app.close();
});

test('refuses a bad name and leaves a broken file alone', async () => {
  const folder = harness.folder('project');
  mkdirSync(path.join(folder, '.claude'), { recursive: true });
  const project = path.join(folder, '.claude', 'settings.json');
  writeFileSync(project, '[1, 2]\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openVariables(page);

  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('1BAD');
  await expect(page.getByText('Letters, digits and _, not starting with a digit.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add' })).toBeDisabled();

  await page.getByRole('radiogroup', { name: 'Settings file' }).getByText('Project').click();
  await expect(page.getByText('The file cannot be changed here')).toBeVisible();
  expect(readFileSync(project, 'utf8')).toBe('[1, 2]\n');
  expect(existsSync(path.join(folder, '.claude', 'settings.local.json'))).toBe(false);
  await app.close();
});
