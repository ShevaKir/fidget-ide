import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

interface Recorded {
  title: string;
  body: string;
  silent: boolean;
}

async function open(mode: string) {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: mode } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  return { app, page };
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

/** The test cannot leave the window for real, so the window says it lost focus. */
async function setFocused(app: ElectronApplication, focused: boolean) {
  await app.evaluate(({ BrowserWindow }, value) => {
    for (const window of BrowserWindow.getAllWindows()) window.isFocused = () => value;
  }, focused);
}

function recorded(app: ElectronApplication): Promise<Recorded[]> {
  return app.evaluate(() => {
    const list = (globalThis as { fidgetNotifications?: Recorded[] }).fidgetNotifications ?? [];
    return list.map(({ title, body, silent }) => ({ title, body, silent }));
  });
}

function clickNotification(app: ElectronApplication, index: number) {
  return app.evaluate((_electron, at) => {
    const list = (globalThis as { fidgetNotifications?: { click(): void }[] }).fidgetNotifications;
    list?.[at]?.click();
  }, index);
}

const badge = (app: ElectronApplication) =>
  app.evaluate(({ app: electronApp }) => electronApp.getBadgeCount());

const card = (page: Page) => page.getByRole('region', { name: 'Allow Bash?' });

test('a request in a window without focus comes as a notification that leads to it', async () => {
  const { app, page } = await open('permission');
  await setFocused(app, false);

  await send(page, 'make a folder');
  await expect(card(page)).toBeVisible();
  await expect
    .poll(() => recorded(app))
    .toEqual([{ title: 'project', body: 'Waiting for permission: Bash', silent: false }]);
  if (process.platform === 'darwin') await expect.poll(() => badge(app)).toBe(1);

  // Another tab is in front; the click brings the waiting session back.
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(card(page)).toBeHidden();
  await clickNotification(app, 0);
  await expect(card(page)).toBeVisible();

  await card(page)
    .getByRole('button', { name: /^Allow/ })
    .click();
  await expect.poll(() => badge(app)).toBe(0);
  await expect
    .poll(async () => (await recorded(app)).map((item) => item.body))
    .toEqual(['Waiting for permission: Bash', 'The agent finished']);
  await app.close();
});

test('a window in focus gets no notification', async () => {
  const { app, page } = await open('permission');
  await setFocused(app, true);

  await send(page, 'make a folder');
  await expect(card(page)).toBeVisible();
  // The tray badge counts the request even when no notification is shown.
  if (process.platform === 'darwin') await expect.poll(() => badge(app)).toBe(1);
  expect(await recorded(app)).toEqual([]);
  await app.close();
});

test('a crashed session is reported', async () => {
  const { app, page } = await open('crash');
  await setFocused(app, false);

  await send(page, 'go');
  await expect
    .poll(async () => (await recorded(app)).map((item) => item.body))
    .toEqual(['Error: fake claude crashed']);
  await app.close();
});

test("today's spending sums the sessions in the agent overview", async () => {
  const { app, page } = await open('working');
  const limits = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Limits' });

  await send(page, 'first');
  await expect(limits).toContainText('Today ≈ $0.25');
  await app.close();
});
