import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const SESSION = '0c65fe9b-b1dc-4e55-8ea8-0f39810387e0';

function scratchFolders(): string[] {
  const root = path.join(harness.userData, 'scratch');
  return existsSync(root) ? readdirSync(root).map((name) => path.join(root, name)) : [];
}

/** The folder of the one quick session a test has started. */
function scratchFolder(): string {
  const [folder] = scratchFolders();
  if (!folder) throw new Error('No quick session folder was created');
  return folder;
}

async function openScratch(app: ElectronApplication, launcher: Page): Promise<Page> {
  const [project] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: 'Quick session' }).click(),
  ]);
  await project.getByRole('tablist', { name: 'Open tabs' }).waitFor();
  return project;
}

async function closeToLauncher(app: ElectronApplication, project: Page): Promise<Page> {
  const [launcher] = await Promise.all([
    app.waitForEvent('window'),
    project.evaluate(() => window.fidget.closeWindow()),
  ]);
  await launcher.getByRole('button', { name: 'Open folder' }).waitFor();
  return launcher;
}

/** What the CLI would leave behind for a session in `cwd`. */
function claudeData(cwd: string): [project: string, history: string, env: string] {
  const config = path.join(harness.root, 'claude-config');
  const project = path.join(config, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(project, { recursive: true });
  const line = { type: 'user', cwd, message: { content: 'Rename the photos' } };
  writeFileSync(path.join(project, `${SESSION}.jsonl`), `${JSON.stringify(line)}\n`);
  const history = path.join(config, 'file-history', SESSION);
  const env = path.join(config, 'session-env', SESSION);
  mkdirSync(history, { recursive: true });
  mkdirSync(env, { recursive: true });
  return [project, history, env];
}

test('opens a session in a new temporary folder without the trust screen', async () => {
  const app = await launch(harness);
  const project = await openScratch(app, await app.firstWindow());

  await expect(project.getByText('Quick session', { exact: true })).toBeVisible();
  await expect(project.getByText(/deleted with its history a day after/)).toBeVisible();
  await expect(project.getByText('Do you trust this folder?')).toBeHidden();
  expect(await project.title()).toBe('Quick session');
  expect(scratchFolders()).toHaveLength(1);

  // Listed apart from recent folders, with when it goes.
  const launcher = await closeToLauncher(app, project);
  await expect(launcher.getByText('Quick sessions')).toBeVisible();
  await expect(launcher.getByText('No messages yet')).toBeVisible();
  await expect(launcher.getByText(/^Deleted in \d+ hours$/)).toBeVisible();
  await expect(launcher.getByText('Open a folder to get started.')).toBeVisible();
  await app.close();
});

test('names a quick session by its first message and deletes it on request', async () => {
  let app = await launch(harness);
  await openScratch(app, await app.firstWindow());
  await app.close();
  const folder = scratchFolder();
  const leftovers = claudeData(folder);

  app = await launch(harness);
  const launcher = await app.firstWindow();
  await expect(launcher.getByText('Rename the photos')).toBeVisible();
  await launcher.getByRole('button', { name: 'Delete Rename the photos now' }).click();

  await expect(launcher.getByText('Quick sessions')).toBeHidden();
  expect(existsSync(folder)).toBe(false);
  for (const item of leftovers) expect(existsSync(item)).toBe(false);
  await app.close();
});

test('deletes an expired folder and its CLI data when the app starts', async () => {
  let app = await launch(harness);
  await openScratch(app, await app.firstWindow());
  await app.close();
  const folder = scratchFolder();
  const leftovers = claudeData(folder);
  const other = claudeData(harness.folder('kept'));

  app = await launch(harness, { env: { FIDGET_SCRATCH_TTL_MS: '0' } });
  await expect.poll(() => existsSync(folder)).toBe(false);
  for (const item of leftovers) await expect.poll(() => existsSync(item)).toBe(false);
  // Another folder's history shares nothing with it and stays.
  expect(existsSync(other[0])).toBe(true);
  await app.close();
});

test('keeps an open quick session and moves a kept one to recent folders', async () => {
  let app = await launch(harness, { env: { FIDGET_SCRATCH_TTL_MS: '0' } });
  const project = await openScratch(app, await app.firstWindow());
  const folder = scratchFolder();

  // Open windows are never swept, even past their time.
  await project.getByRole('button', { name: 'Keep' }).click();
  await expect(project.getByText('Quick session', { exact: true })).toBeHidden();
  await expect(project.getByText(path.basename(folder))).toBeVisible();

  const launcher = await closeToLauncher(app, project);
  await expect(launcher.getByText('Quick sessions')).toBeHidden();
  await expect(
    launcher.getByRole('button', { name: new RegExp(`^${path.basename(folder)}`) }),
  ).toBeVisible();
  await app.close();

  app = await launch(harness, { env: { FIDGET_SCRATCH_TTL_MS: '0' } });
  await (await app.firstWindow()).getByText('Recent').waitFor();
  expect(existsSync(folder)).toBe(true);
  await app.close();
});
