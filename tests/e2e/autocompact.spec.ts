import { expect, test, type Page } from '@playwright/test';
import {
  claudeLog,
  createHarness,
  launch,
  openFromLauncher,
  openTrusted,
  type Harness,
} from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function open(mode: string, env: Record<string, string> = {}) {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: mode, ...env } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  return { app, page };
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

const context = (page: Page) =>
  page.getByRole('region', { name: 'Agent overview' }).getByRole('region', { name: 'Context' });
const windowMenu = (page: Page) =>
  context(page).getByRole('button', { name: 'Auto-compact window' });
const spawns = () =>
  claudeLog(harness)
    .filter((entry) => entry['event'] === 'spawn')
    .map((entry) => entry['args'] as string[]);
/** The process starts a moment after the message is sent. */
const spawnCount = () => expect.poll(() => spawns().length);

async function choose(page: Page, item: string) {
  await windowMenu(page).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('shows where the agent compacts and relaunches the session with a new window', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await expect(windowMenu(page)).toHaveText('Compacts at 167K of 200K · Claude Code default');
  expect(spawns()).toHaveLength(1);
  expect(spawns()[0]).not.toContain('--autocompact');

  await choose(page, '400K');
  await expect(windowMenu(page)).toHaveText('Compacts at 367K of 400K · your size');
  await expect(context(page)).toContainText('5%');
  expect(spawns()).toHaveLength(2);
  const relaunch = spawns()[1] ?? [];
  expect(relaunch).toContain('--resume');
  expect(relaunch.slice(relaunch.indexOf('--autocompact'))).toEqual(
    expect.arrayContaining(['--autocompact', '400000']),
  );

  // The same conversation goes on in the new process.
  await send(page, 'second');
  await expect(page.getByRole('log')).toContainText('second');
  expect(spawns()).toHaveLength(2);

  await choose(page, 'Off');
  await expect(windowMenu(page)).toHaveText('Auto-compact is off');
  expect(spawns()[2]).toEqual(
    expect.arrayContaining(['--settings', JSON.stringify({ autoCompactEnabled: false })]),
  );
  await app.close();
});

test('takes a custom size in thousands of tokens', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await spawnCount().toBe(1);
  await choose(page, 'Custom…');
  const field = context(page).getByRole('spinbutton', { name: /thousands of tokens/ });
  await field.fill('50');
  await context(page).getByRole('button', { name: 'Apply' }).click();
  // Below the CLI's minimum: nothing is launched.
  expect(spawns()).toHaveLength(1);

  await field.fill('300');
  await context(page).getByRole('button', { name: 'Apply' }).click();
  await expect(windowMenu(page)).toHaveText('Compacts at 267K of 300K · your size');
  expect(spawns()[1]).toEqual(expect.arrayContaining(['--autocompact', '300000']));

  await windowMenu(page).click();
  await expect(page.getByRole('menuitem', { name: 'Custom: 300K' })).toBeVisible();
  await app.close();
});

test('waits for the running turn before it relaunches', async () => {
  const { app, page } = await open('hang');
  await send(page, 'first');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await spawnCount().toBe(1);

  await choose(page, '400K');
  await expect(windowMenu(page)).toContainText('applies after this turn');
  expect(spawns()).toHaveLength(1);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(windowMenu(page)).toHaveText('Compacts at 367K of 400K · your size');
  await spawnCount().toBe(2);
  expect(spawns()[1]).toEqual(expect.arrayContaining(['--autocompact', '400000']));
  await app.close();
});

test('new sessions of the project start with the chosen window', async () => {
  const first = await open('simple');
  await send(first.page, 'first');
  await choose(first.page, '200K');
  await expect(windowMenu(first.page)).toHaveText('Compacts at 167K of 200K · your size');
  await first.app.close();

  // Trusted already, so the project opens without asking.
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'simple' } });
  const page = await openFromLauncher(app, await app.firstWindow(), harness.folder('project'));
  await expect(windowMenu(page)).toHaveText('Auto-compact: 200K');
  await send(page, 'again');
  await expect(windowMenu(page)).toHaveText('Compacts at 167K of 200K · your size');
  expect(spawns().at(-1)).toEqual(expect.arrayContaining(['--autocompact', '200000']));
  await app.close();
});

test('a window from the environment cannot be changed here', async () => {
  const { app, page } = await open('simple', { FAKE_CLAUDE_AUTOCOMPACT_ENV: '500000' });
  await send(page, 'first');
  await expect(windowMenu(page)).toHaveText(
    'Compacts at 467K of 500K · from CLAUDE_CODE_AUTO_COMPACT_WINDOW',
  );
  await windowMenu(page).click();
  await expect(page.getByRole('menuitem', { name: '400K' })).toBeDisabled();
  await app.close();
});
