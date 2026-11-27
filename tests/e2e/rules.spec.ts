import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const permissions = (page: Page) =>
  page.getByRole('region', { name: 'Agent overview' }).getByRole('region', { name: 'Permissions' });
const card = (page: Page) => page.getByRole('region', { name: 'Allow Bash?' });
const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function start() {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'permission' } });
  const folder = harness.folder('project');
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await send(page, 'make a folder');
  await card(page)
    .getByRole('button', { name: /^Allow/ })
    .click();
  await expect(stream(page).getByText('finished after approval')).toBeVisible();
  await permissions(page)
    .getByRole('button', { name: /^Without asking/ })
    .click();
  return { app, page, folder };
}

async function addRule(page: Page, rule: string, scope: string) {
  await permissions(page).getByRole('button', { name: 'Add rule' }).click();
  const form = permissions(page).getByRole('form', { name: 'Add rule' });
  await form.getByRole('textbox', { name: 'Rule' }).fill(rule);
  await form
    .getByRole('radiogroup', { name: 'Where to save' })
    .getByRole('radio', { name: scope, exact: true })
    .click();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toBeHidden();
}

test('a rule added in the overview stops the question', async () => {
  const { app, page, folder } = await start();
  await expect(permissions(page)).toContainText('No rules yet.');

  await addRule(page, 'Bash(mkdir:*)', 'only me');
  const local = path.join(folder, '.claude', 'settings.local.json');
  expect(readJson(local)).toEqual({ permissions: { allow: ['Bash(mkdir:*)'] } });
  const rules = permissions(page).getByRole('list', { name: 'Permission rules' });
  await expect(rules.getByRole('listitem')).toHaveText(/allow\s*Bash\(mkdir:\*\)\s*only me/);

  await send(page, 'make another folder');
  await expect(stream(page).getByText('made it without asking')).toBeVisible();
  await expect(card(page)).toBeHidden();

  await rules.getByRole('button', { name: 'Remove rule Bash(mkdir:*)' }).click();
  await expect(permissions(page)).toContainText('No rules yet.');
  expect(readJson(local)).toEqual({});
  await app.close();
});

test('each level writes its own file', async () => {
  const { app, page, folder } = await start();

  await addRule(page, 'Bash(npm test:*)', 'project');
  await addRule(page, 'WebFetch', 'all projects');
  expect(readJson(path.join(folder, '.claude', 'settings.json'))).toEqual({
    permissions: { allow: ['Bash(npm test:*)'] },
  });
  // The tests point "all projects" at their own folder, never at ~/.claude.
  expect(readJson(path.join(harness.root, 'claude-config', 'settings.json'))).toEqual({
    permissions: { allow: ['WebFetch'] },
  });
  const rules = permissions(page).getByRole('list', { name: 'Permission rules' });
  await expect(rules.getByRole('listitem')).toHaveCount(2);
  await expect(rules).toContainText('project');
  await expect(rules).toContainText('all projects');
  expect(existsSync(path.join(folder, '.claude', 'settings.local.json'))).toBe(false);
  await app.close();
});

test('a wrong rule is refused, and broken JSON is not saved', async () => {
  const { app, page, folder } = await start();

  await permissions(page).getByRole('button', { name: 'Add rule' }).click();
  const form = permissions(page).getByRole('form', { name: 'Add rule' });
  await form.getByRole('textbox', { name: 'Rule' }).fill('npm test');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form).toContainText('Not a permission rule');
  await form.getByRole('button', { name: 'Cancel' }).click();

  await addRule(page, 'Bash(mkdir:*)', 'only me');
  const local = path.join(folder, '.claude', 'settings.local.json');
  const saved = readFileSync(local, 'utf8');
  await permissions(page).getByRole('button', { name: 'Bash(mkdir:*)', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Text of settings.local.json' });
  await expect(editor).toHaveValue(saved);
  await editor.fill('{ "permissions": ');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Not valid JSON/)).toBeVisible();
  expect(readFileSync(local, 'utf8')).toBe(saved);
  await app.close();
});
