import { expect, test, type Page } from '@playwright/test';
import {
  claudeLog,
  createHarness,
  launch,
  openTrusted,
  trackPageErrors,
  type Harness,
} from './support/app';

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
const statusDot = (page: Page) => page.getByRole('tab').locator('span').first();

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

test('shows tool calls collapsed and expands them', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'tools' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'write a file');
  const row = stream(page).getByRole('button', { name: /Write.*hello\.txt/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('+1');
  await expect(stream(page).getByText('File created successfully')).toBeHidden();

  await row.click();
  await expect(stream(page).getByText('File created successfully')).toBeVisible();
  await expect(stream(page).getByRole('button', { name: /Thought for/ })).toBeVisible();
  await app.close();
});

test('renders Markdown, colors code and keeps raw HTML inert', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const errors = trackPageErrors(page);

  await send(page, 'markdown');
  await expect(stream(page).getByRole('heading', { name: 'Result' })).toBeVisible();
  await expect(stream(page).locator('img')).toHaveCount(0);
  await expect(stream(page).locator('pre code span').first()).toBeVisible();

  const colored = await stream(page)
    .locator('pre code span')
    .evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size);
  expect(colored).toBeGreaterThan(1);
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  expect(errors).toEqual([]);
  await app.close();
});

test('opens links outside the app only for safe protocols', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { opened?: string[] }).opened = opened;
    shell.openExternal = async (url) => {
      opened.push(url);
    };
  });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'markdown');
  await stream(page).getByRole('link', { name: 'the docs' }).click();
  await page.evaluate(() => window.fidget.openExternal('file:///etc/passwd'));

  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened))
    .toEqual(['https://example.com/docs']);
  await app.close();
});

test('Stop ends the turn and keeps the session', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long task');
  await expect(stream(page).getByText('working on it')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect(stream(page).getByText('Stopped')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();

  const log = claudeLog(harness);
  expect(log.filter((entry) => entry['event'] === 'spawn')).toHaveLength(1);
  expect(log.some((entry) => entry['event'] === 'sigterm')).toBe(false);
  await app.close();
});

test('Stop kills a CLI that ignores the interrupt', async () => {
  test.slow();
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'ignore-interrupt' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long task');
  await expect(stream(page).getByText('working on it')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect
    .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'), {
      timeout: 10_000,
    })
    .toBe(true);
  await app.close();
});

test('stays running until background tasks finish', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'background' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'spawn a subagent');
  await expect(stream(page).getByText('started a subagent')).toBeVisible();
  await expect(statusDot(page)).toHaveClass(/running/);
  await expect(statusDot(page)).toHaveClass(/done/);
  await app.close();
});

test('keeps a long stream light and does not fight manual scrolling', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'long' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long output');
  await expect(stream(page).getByText('line 2999')).toBeVisible();
  expect(await stream(page).locator('[data-index]').count()).toBeLessThan(100);

  const scroller = page.locator('[role=log]').locator('..');
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(150);
  await expect(stream(page).getByText('line 0', { exact: true })).toBeVisible();
  await app.close();
});
