import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeLog, createHarness, launch, openTrusted, type Harness } from './support/app';

// Empty and error states of a project window (0.4.2, spec 4.15).

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const fakeClaude = fileURLToPath(new URL('./support/fake-claude.mjs', import.meta.url));
const statusBar = (page: Page) => page.getByRole('contentinfo');
const environmentRow = (page: Page) => page.getByRole('listitem', { name: 'Claude Code' });

/** A window as low as a CI runner's screen, where the environment row starts out of sight. */
async function lowWindow(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.setSize(1024, 600);
  });
}

/** Messages the session sent to the fake CLI. */
function sentTexts(): string[] {
  return claudeLog(harness)
    .filter((entry) => entry['event'] === 'message')
    .map((entry) => entry['message'] as { type?: string; message?: { content?: unknown } })
    .filter((message) => message.type === 'user')
    .map((message) => JSON.stringify(message.message?.content));
}

test('no Claude Code: the window says so, points to the install and checks again', async () => {
  // The CLI is not there yet; the test puts it in place later, as an install would.
  const claudePath = path.join(harness.root, 'later', 'claude');
  const app = await launch(harness, { claudePath });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await lowWindow(app);

  const notice = page.getByRole('alert', { name: 'Claude Code is not installed' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Install' }).click();
  await expect(environmentRow(page)).toBeInViewport();
  await expect(environmentRow(page)).toContainText('Not found');

  harness.folder('later');
  symlinkSync(fakeClaude, claudePath);
  await notice.getByRole('button', { name: 'Check again' }).click();
  await expect(notice).toBeHidden();
  await expect(statusBar(page).getByText('Claude Code 9.9.9')).toBeVisible();
  await app.close();
});

test('signed out: the window points to the sign-in in the environment section', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_LOGGED_IN: 'no' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await lowWindow(app);

  const notice = page.getByRole('alert', { name: 'Claude Code is not signed in' });
  await expect(notice).toBeVisible();
  // Nothing to offer before the CLI can answer.
  await expect(page.getByRole('group', { name: 'No CLAUDE.md in this project' })).toBeHidden();
  await notice.getByRole('button', { name: 'Sign in' }).click();
  await expect(environmentRow(page).getByRole('button', { name: 'Sign in' })).toBeInViewport();
  await app.close();
});

test('a CLI newer than the checked one gets a warning, and work goes on', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));

  // The fake CLI is 9.9.9, newer than any version Fidget IDE was checked with.
  await expect(
    statusBar(page).getByRole('img', { name: /was checked with Claude Code [\d.]+; this version/ }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await app.close();
});

test('a checked CLI version has no warning', async () => {
  writeFileSync(path.join(harness.root, 'claude-version'), '2.1.0');
  const app = await launch(harness, { env: { FIDGET_CLAUDE_LATEST: '2.1.0' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));

  await expect(statusBar(page).getByRole('button', { name: /Claude Code 2\.1\.0/ })).toBeVisible();
  await expect(statusBar(page).getByRole('img')).toHaveCount(0);
  await app.close();
});

test('no CLAUDE.md: an empty session offers to have the agent write one', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));

  const offer = page.getByRole('group', { name: 'No CLAUDE.md in this project' });
  await expect(offer).toBeVisible();
  await offer.getByRole('button', { name: 'Create with the agent' }).click();
  await expect(offer).toBeHidden();
  await expect.poll(sentTexts).toContainEqual(expect.stringContaining('/init'));
  await app.close();
});

test('a project with CLAUDE.md gets no offer', async () => {
  const folder = harness.folder('project');
  writeFileSync(path.join(folder, 'CLAUDE.md'), '# Project\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await expect(page.getByText('Ask the agent about this project.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'No CLAUDE.md in this project' })).toBeHidden();
  await app.close();
});

test('no sessions: the Sessions window explains them and starts one', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await page
    .getByRole('tablist', { name: 'Open tabs' })
    .getByRole('button', { name: 'Close' })
    .click();
  await expect(page.getByRole('tab')).toHaveCount(0);

  const sessions = page.getByRole('region', { name: 'Sessions' });
  await expect(sessions).toContainText('No sessions yet.');
  await expect(sessions).toContainText('A session is a conversation with the agent');
  await sessions.getByRole('button', { name: 'New session' }).click();
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(sessions).not.toContainText('No sessions yet.');
  await app.close();
});
