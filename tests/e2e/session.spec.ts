import { expect, test, type Page } from '@playwright/test';
import { claudeLog, createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });

test('shows the agent reply', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'ping');
  await expect(stream(page).getByText('ping')).toBeVisible();
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
  await app.close();
});

test('keeps one process across messages, in the project folder', async () => {
  const folder = harness.folder('a');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await send(page, 'first');
  await expect(stream(page).getByText('pong', { exact: false })).toHaveCount(1);
  await send(page, 'second');
  await expect(stream(page).getByText('pong', { exact: false })).toHaveCount(2);

  const log = claudeLog(harness);
  const spawns = log.filter((entry) => entry['event'] === 'spawn');
  expect(spawns).toHaveLength(1);
  expect(spawns[0]?.['cwd']).toBe(folder);
  expect(spawns[0]?.['args']).toEqual(expect.arrayContaining(['--permission-mode', 'plan']));
  expect(log.filter((entry) => entry['event'] === 'message')).toHaveLength(2);
  await app.close();
});

test('Shift+Enter adds a line and blank input is not sent', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });

  await prompt.press('Enter');
  await prompt.pressSequentially('one');
  await prompt.press('Shift+Enter');
  await prompt.pressSequentially('two');
  await expect(prompt).toHaveValue('one\ntwo');
  expect(claudeLog(harness)).toEqual([]);
  await app.close();
});

test('stops the process when the window closes', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  await send(page, 'ping');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

  await page.close();
  await expect
    .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'))
    .toBe(true);
  await app.close();
});

test('shows a crash of the CLI as an error', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'crash' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'ping');
  await expect(stream(page).getByText('fake claude crashed')).toBeVisible();
  await app.close();
});

test('reports a missing CLI', async () => {
  const app = await launch(harness, { claudePath: '/does/not/exist/claude' });
  const launcher = await app.firstWindow();
  await expect(launcher.getByText('Claude Code not found')).toBeVisible();

  const page = await openTrusted(app, launcher, harness.folder('a'));
  await send(page, 'ping');
  await expect(stream(page).getByText('Claude Code is not installed')).toBeVisible();
  await app.close();
});
