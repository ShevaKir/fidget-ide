import { expect, test } from '@playwright/test';
import { createHarness, launch, openFromLauncher, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

test('starts on an empty launcher', async () => {
  const app = await launch(harness);
  const launcher = await app.firstWindow();
  await expect(launcher.getByText('Open a folder to get started.')).toBeVisible();
  await expect(launcher.getByText('Claude Code 9.9.9')).toBeVisible();
  await app.close();
});

test('blocks an untrusted folder behind the trust screen', async () => {
  const app = await launch(harness);
  const launcher = await app.firstWindow();
  const project = await openFromLauncher(app, launcher, harness.folder('a'));

  await expect(project.getByText('Do you trust this folder?')).toBeVisible();
  await expect(project.getByRole('tablist')).toBeHidden();

  const refused = await project.evaluate(() =>
    window.fidget
      .sendToAgent(crypto.randomUUID(), 'hi', [], { mode: 'manual', model: null, resume: false })
      .then(
        () => false,
        () => true,
      ),
  );
  expect(refused).toBe(true);
  await app.close();
});

test('declining trust returns to the launcher', async () => {
  const app = await launch(harness);
  const launcher = await app.firstWindow();
  const project = await openFromLauncher(app, launcher, harness.folder('a'));

  const [next] = await Promise.all([
    app.waitForEvent('window'),
    project.getByRole('button', { name: 'Don’t open' }).click(),
  ]);
  await expect(next.getByRole('button', { name: 'Open folder' })).toBeVisible();
  await app.close();
});

test('remembers trust and recent folders after a restart', async () => {
  const folder = harness.folder('a');
  let app = await launch(harness);
  await openTrusted(app, await app.firstWindow(), folder);
  await app.close();

  app = await launch(harness);
  const launcher = await app.firstWindow();
  const recent = launcher.getByRole('button', { name: /^a/ });
  await expect(recent).toBeVisible();

  const [project] = await Promise.all([app.waitForEvent('window'), recent.click()]);
  await expect(project.getByRole('tablist')).toBeVisible();
  await expect(project.getByText('Do you trust this folder?')).toBeHidden();
  await app.close();
});

test('removes a folder from the recent list', async () => {
  const folder = harness.folder('a');
  let app = await launch(harness);
  await openTrusted(app, await app.firstWindow(), folder);
  await app.close();

  app = await launch(harness);
  const launcher = await app.firstWindow();
  await launcher.getByRole('button', { name: 'Remove a from recent' }).click();
  await expect(launcher.getByText('Open a folder to get started.')).toBeVisible();
  await app.close();
});

test('opens a folder from the application menu', async () => {
  const first = harness.folder('a');
  const second = harness.folder('b');
  const app = await launch(harness);
  await openTrusted(app, await app.firstWindow(), first);

  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [filePath],
    })) as typeof dialog.showOpenDialog;
  }, second);
  const [project] = await Promise.all([
    app.waitForEvent('window'),
    app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()?.items.flatMap((entry) => entry.submenu?.items ?? []);
      item?.find((entry) => entry.label === 'Open Folder…')?.click();
    }),
  ]);
  await expect(project.getByText('Do you trust this folder?')).toBeVisible();
  await app.close();
});

test('opens a new launcher window from the menu and the app icon', async () => {
  const app = await launch(harness);
  await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  const [launcher] = await Promise.all([
    app.waitForEvent('window'),
    app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()?.items.flatMap((entry) => entry.submenu?.items ?? []);
      item?.find((entry) => entry.label === 'New Window')?.click();
    }),
  ]);
  await expect(launcher.getByRole('button', { name: 'Open folder' })).toBeVisible();
  await launcher.close();

  // A second start with the argument, as the Windows jump list and the Linux action do.
  const [next] = await Promise.all([
    app.waitForEvent('window'),
    app.evaluate(({ app: electronApp }) => {
      electronApp.emit('second-instance', {}, ['fidget', '--new-window'], process.cwd(), {});
    }),
  ]);
  await expect(next.getByRole('button', { name: 'Open folder' })).toBeVisible();
  await app.close();
});
