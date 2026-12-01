import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

/** The folder the environment section searches instead of PATH (see the harness). */
function tools(): string {
  const folder = path.join(harness.root, 'tools');
  mkdirSync(folder, { recursive: true });
  return folder;
}

function script(name: string, body: string) {
  const file = path.join(tools(), name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

/** A fake `gh`: signed out until `gh auth login` leaves its marker. */
function fakeGh() {
  const marker = path.join(harness.root, 'gh-login');
  script(
    'gh',
    `case "$1 $2" in
  "--version ") echo "gh version 2.80.0 (2026-10-01)";;
  "auth status") if [ -f "${marker}" ]; then echo "Logged in to github.com account octotest"; exit 0; else echo "You are not logged into any GitHub hosts" >&2; exit 1; fi;;
  "auth login") echo "Logged in" ; touch "${marker}";;
esac`,
  );
}

function realGit() {
  const git = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim();
  symlinkSync(git, path.join(tools(), 'git'));
}

async function openEnvironment(page: Page) {
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment' })
    .click();
}

const row = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true });

test('lists the tools by group, with versions, sign-ins and what is missing', async () => {
  realGit();
  fakeGh();
  script('brew', 'echo "Homebrew 4.6.0"');
  const app = await launch(harness, {
    env: { GIT_CONFIG_GLOBAL: path.join(harness.root, 'gitconfig') },
  });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);

  const section = page.getByRole('region', { name: 'Environment' });
  for (const group of ['Required', 'Recommended', 'Optional', 'System']) {
    await expect(section.getByText(group, { exact: true })).toBeVisible();
  }
  await expect(row(page, 'Git')).toContainText(/\d+\.\d+/);
  await expect(row(page, 'Claude Code')).toContainText('9.9.9');
  await expect(row(page, 'Claude Code')).toContainText('Signed in as test@example.com');
  await expect(row(page, 'GitHub CLI')).toContainText('2.80.0');
  await expect(row(page, 'GitHub CLI')).toContainText('Not signed in');
  await expect(row(page, 'Google Chrome')).toContainText('Not found');
  await expect(row(page, 'Homebrew')).toContainText('4.6.0');
  await app.close();
});

test('signs in to a tool in a terminal tab after showing the command, then checks again', async () => {
  fakeGh();
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);

  await row(page, 'GitHub CLI').getByRole('button', { name: 'Sign in' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to GitHub CLI?' });
  await expect(dialog).toContainText('gh auth login');
  await dialog.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('tab', { name: /^Terminal:/ })).toBeVisible();
  await expect.poll(() => existsSync(path.join(harness.root, 'gh-login'))).toBe(true);
  // The section rereads itself when the command ends.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(row(page, 'GitHub CLI')).toContainText('Signed in as octotest', {
    timeout: 10_000,
  });
  await app.close();
});

test('shows the exact install command and runs nothing on cancel', async () => {
  script('brew', 'echo "Homebrew 4.6.0"');
  const app = await launch(harness, { env: { FAKE_CLAUDE_LOGGED_IN: 'no' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);
  const tabs = await page.getByRole('tab').count();

  await row(page, 'GitHub CLI').getByRole('button', { name: 'Install' }).click();
  const dialog = page.getByRole('dialog', { name: 'Install GitHub CLI?' });
  await expect(dialog).toContainText('brew install gh');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab')).toHaveCount(tabs);
  // Claude Code is there but signed out: the row offers its own sign-in.
  await expect(row(page, 'Claude Code')).toContainText('Not signed in');
  await expect(row(page, 'Claude Code').getByRole('button', { name: 'Sign in' })).toBeVisible();
  await app.close();
});

test('writes the git name and email to the global config from the form', async () => {
  realGit();
  const config = path.join(harness.root, 'gitconfig');
  const app = await launch(harness, { env: { GIT_CONFIG_GLOBAL: config } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);

  const git = row(page, 'Git');
  await expect(git).toContainText('Commits need a name and an email.');
  await git.getByRole('textbox', { name: 'Name' }).fill('Test Person');
  await git.getByRole('textbox', { name: 'Email' }).fill('person@example.com');
  await git.getByRole('button', { name: 'Save' }).click();
  await expect(git).toContainText('Saved.');
  await expect(git).not.toContainText('Commits need a name');
  const written = readFileSync(config, 'utf8');
  expect(written).toContain('Test Person');
  expect(written).toContain('person@example.com');
  await app.close();
});

test('warns about a second Claude Code install', async () => {
  script('claude', 'echo "1.0.0 (Claude Code)"');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);
  await expect(row(page, 'Claude Code')).toContainText('Found 1 more install');
  await expect(row(page, 'Claude Code')).toContainText(path.join(tools(), 'claude'));
  await app.close();
});
