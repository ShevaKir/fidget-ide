import { expect, test, type Page } from '@playwright/test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const statusBar = (page: Page) => page.getByRole('contentinfo');
/** The Claude Code row of the environment section, with its update details (D-147). */
const section = (page: Page) => page.getByRole('listitem', { name: 'Claude Code' });

/** A fake `brew` on the tools PATH: `upgrade` installs the next version, as Homebrew would. */
function fakeBrew() {
  const folder = path.join(harness.root, 'tools');
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'brew');
  writeFileSync(
    file,
    `#!/bin/sh\necho "brew $*"\nprintf '%s' "$FAKE_CLAUDE_NEXT_VERSION" > "$FAKE_CLAUDE_VERSION_FILE"\n`,
  );
  chmodSync(file, 0o755);
}

async function open(env: Record<string, string>, folder = 'project') {
  const app = await launch(harness, { env });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder(folder));
  return { app, page };
}

test('the status bar points to the settings, where the update runs', async () => {
  fakeBrew();
  const { app, page } = await open({
    FIDGET_CLAUDE_LATEST: '10.0.0',
    FAKE_CLAUDE_NEXT_VERSION: '10.0.0',
  });
  // The version stays as before; the mark next to it says an update exists.
  const hint = statusBar(page).getByRole('button', {
    name: 'Claude Code 9.9.9. Claude Code 10.0.0 is available',
  });
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Claude Code 9.9.9');

  await hint.click();
  await expect(section(page)).toBeInViewport();
  // The row shows the version and its update details, with nothing to unfold.
  await expect(section(page)).toContainText('9.9.9');
  await expect(section(page)).toContainText('Homebrew · latest');
  await expect(section(page)).toContainText('Newest version10.0.0');

  await section(page).getByRole('button', { name: 'Update' }).click();
  const dialog = page.getByRole('dialog', { name: 'Update Claude Code?' });
  // `claude update` only prints this command for Homebrew, so Fidget IDE runs it itself.
  await expect(dialog).toContainText('brew upgrade claude-code@latest');
  await dialog.getByRole('button', { name: 'Update' }).click();

  // A card shows how it goes, with no terminal tab; when it ends, every window reads the
  // version again.
  const run = page.getByRole('region', { name: 'Updating Claude Code' });
  await expect(run.getByRole('status')).toHaveText('Done', { timeout: 10_000 });
  await expect(run).toContainText('brew upgrade claude-code@latest');
  await expect(page.getByRole('tab', { name: /^Terminal:/ })).toHaveCount(0);
  await expect(
    statusBar(page).getByRole('button', { name: 'Claude Code 10.0.0. The newest version' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(hint).toBeHidden();
  await app.close();
});

test('Launcher shows the version in its status bar and updates from the environment', async () => {
  fakeBrew();
  const app = await launch(harness, {
    env: { FIDGET_CLAUDE_LATEST: '10.0.0', FAKE_CLAUDE_NEXT_VERSION: '10.0.0' },
  });
  const launcher = await app.firstWindow();
  // Launcher checks the update too (D-156): the mark shows without a project window.
  const hint = statusBar(launcher).getByRole('button', {
    name: 'Claude Code 9.9.9. Claude Code 10.0.0 is available',
  });
  await expect(hint).toBeVisible();

  // A click opens the environment, with Claude Code's update details under its row.
  await hint.click();
  await expect(launcher.getByRole('region', { name: 'Set up your environment' })).toBeVisible();
  await expect(section(launcher)).toBeInViewport();
  await expect(section(launcher)).toContainText('Newest version10.0.0');

  await section(launcher).getByRole('button', { name: 'Update' }).click();
  const dialog = launcher.getByRole('dialog', { name: 'Update Claude Code?' });
  await expect(dialog).toContainText('brew upgrade claude-code@latest');
  await dialog.getByRole('button', { name: 'Update' }).click();

  const run = launcher.getByRole('region', { name: 'Updating Claude Code' });
  await expect(run.getByRole('status')).toHaveText('Done', { timeout: 10_000 });
  await expect(
    statusBar(launcher).getByRole('button', { name: 'Claude Code 10.0.0. The newest version' }),
  ).toBeVisible({ timeout: 10_000 });
  await app.close();
});

test('the update dialog warns about running sessions', async () => {
  const { app, page } = await open({
    FIDGET_CLAUDE_LATEST: '10.0.0',
    FAKE_CLAUDE_MODE: 'hang',
    FAKE_CLAUDE_INSTALL: 'npm',
  });
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('work');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('working on it')).toBeVisible();

  await statusBar(page)
    .getByRole('button', { name: /is available/ })
    .click();
  // The count of running sessions is read when the check runs.
  await section(page).getByRole('button', { name: 'Check again' }).click();
  await section(page).getByRole('button', { name: 'Update' }).click();
  await expect(page.getByRole('dialog')).toContainText(
    '1 running session keeps the old version until restarted.',
  );
  // An npm install updates through the CLI itself.
  await expect(page.getByRole('dialog')).toContainText('claude update');
  await app.close();
});

test('an up-to-date CLI and a failed check stay quiet', async () => {
  let { app, page } = await open({});
  const current = statusBar(page).getByRole('button', {
    name: 'Claude Code 9.9.9. The newest version',
  });
  await expect(current).toBeVisible();
  await expect(statusBar(page).getByRole('button', { name: /is available/ })).toHaveCount(0);
  // A click on the version leads to the same settings section.
  await current.click();
  await expect(section(page)).toBeInViewport();
  await app.close();

  ({ app, page } = await open({ FIDGET_CLAUDE_LATEST: 'offline' }, 'other'));
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment', exact: true })
    .click();
  await expect(section(page)).toContainText('Could not check');
  await expect(statusBar(page).getByRole('button', { name: /is available/ })).toHaveCount(0);
  await app.close();
});

test('a stable Homebrew install shows how to move to latest', async () => {
  const { app, page } = await open({ FAKE_CLAUDE_CHANNEL: 'stable' });
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment', exact: true })
    .click();
  await expect(section(page)).toContainText('Homebrew · stable');
  await expect(section(page)).toContainText('brew install --cask claude-code@latest');
  await app.close();
});
