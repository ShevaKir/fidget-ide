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

/**
 * A fake `gh`: signed out until `gh auth login` leaves its marker. Its login prints a one-time
 * code and waits for Enter, as `gh auth login --web` does.
 */
function fakeGh() {
  const marker = path.join(harness.root, 'gh-login');
  script(
    'gh',
    `case "$1 $2" in
  "--version ") echo "gh version 2.80.0 (2026-10-01)";;
  "auth status") if [ -f "${marker}" ]; then echo "Logged in to github.com account octotest"; exit 0; else echo "You are not logged into any GitHub hosts" >&2; exit 1; fi;;
  "auth login") echo "$*" > "${marker}.args"; echo "! First copy your one-time code: AB12-CD34"; printf "Press Enter to open https://github.com/login/device in your browser... "; read answer; echo "Logged in as octotest"; touch "${marker}";;
esac`,
  );
}

/** A fake `brew` whose install asks for a password, as Homebrew's installers may. */
function fakeBrewAskingPassword() {
  const password = path.join(harness.root, 'brew-password');
  script(
    'brew',
    `case "$1" in
  --version) echo "Homebrew 4.6.0";;
  install) if [ "$2" = git ]; then echo "Error: git: no bottle available"; exit 1; fi; echo "==> Downloading $2"; printf "Password:"; read secret; printf '%s' "$secret" > "${password}"; echo; echo "==> Installed $2";;
esac`,
  );
  return password;
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

function realGit() {
  const git = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim();
  symlinkSync(git, path.join(tools(), 'git'));
}

async function openEnvironment(page: Page) {
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment', exact: true })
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

  const section = page.getByRole('region', { name: 'Environment', exact: true });
  for (const group of ['Required', 'Recommended', 'Optional', 'System']) {
    await expect(section.getByText(group, { exact: true })).toBeVisible();
  }
  await expect(row(page, 'Git')).toContainText(/\d+\.\d+/);
  await expect(row(page, 'Claude Code')).toContainText('9.9.9');
  await expect(row(page, 'Claude Code')).toContainText('Signed in as test@example.com');
  await expect(row(page, 'GitHub CLI')).toContainText('2.80.0');
  await expect(row(page, 'GitHub CLI')).toContainText('Not signed in');
  await expect(row(page, 'Google Chrome')).toContainText('Not found');
  await expect(
    row(page, 'Google Chrome').getByRole('button', { name: 'Open the instructions' }),
  ).toBeVisible();
  await expect(row(page, 'Homebrew')).toContainText('4.6.0');
  await app.close();
});

test('signs in with a progress card: the code and a button instead of a terminal tab', async () => {
  fakeGh();
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);
  const tabs = await page.getByRole('tab').count();

  await row(page, 'GitHub CLI').getByRole('button', { name: 'Sign in' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to GitHub CLI?' });
  await expect(dialog).toContainText(
    'gh auth login --web --git-protocol https --hostname github.com',
  );
  await dialog.getByRole('button', { name: 'Sign in' }).click();

  const run = card(page, 'Signing in to GitHub CLI');
  await expect(run.getByRole('status')).toHaveText('Waiting for you');
  await expect(run).toContainText('AB12-CD34');
  // The terminal stays folded: nothing here needs typing.
  await expect(run.getByRole('button', { name: 'Details' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.getByRole('tab')).toHaveCount(tabs);

  await run.getByRole('button', { name: 'Copy' }).click();
  await expect(run.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('AB12-CD34');

  await run.getByRole('button', { name: 'Open GitHub' }).click();
  await expect(run.getByRole('status')).toHaveText('Done');
  expect(readFileSync(path.join(harness.root, 'gh-login.args'), 'utf8')).toContain(
    'auth login --web --git-protocol https --hostname github.com',
  );
  // The section rereads itself when the command ends.
  await expect(row(page, 'GitHub CLI')).toContainText('Signed in as octotest', {
    timeout: 10_000,
  });
  await run.getByRole('button', { name: 'Close' }).click();
  await expect(run).toBeHidden();
  await app.close();
});

test('opens the details for a password and fails visibly', async () => {
  const password = fakeBrewAskingPassword();
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);

  await row(page, 'GitHub CLI').getByRole('button', { name: 'Install' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Install' }).click();

  const run = card(page, 'Installing GitHub CLI');
  await expect(run.getByRole('status')).toHaveText('Waiting for you');
  await expect(run).toContainText('Type your password in the terminal below');
  await expect(run.getByRole('button', { name: 'Details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await run.locator('iframe[title="Terminal"]').contentFrame().locator('.xterm').click();
  await page.keyboard.type('secret');
  await page.keyboard.press('Enter');
  await expect(run.getByRole('status')).toHaveText('Done');
  await expect(run).toContainText('==> Installed gh');
  expect(readFileSync(password, 'utf8')).toBe('secret');

  await row(page, 'Git').getByRole('button', { name: 'Install' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Install' }).click();
  const failed = card(page, 'Installing Git');
  await expect(failed.getByRole('status')).toHaveText('Failed with code 1');
  await expect(failed).toContainText('Error: git: no bottle available');
  await expect(failed.getByRole('button', { name: 'Details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await app.close();
});

test('stops a run from its card', async () => {
  fakeGh();
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await openEnvironment(page);
  await row(page, 'GitHub CLI').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click();

  const run = card(page, 'Signing in to GitHub CLI');
  await expect(run.getByRole('status')).toHaveText('Waiting for you');
  await run.getByRole('button', { name: 'Stop' }).click();
  await expect(run.getByRole('status')).toHaveText('Stopped');
  expect(existsSync(path.join(harness.root, 'gh-login'))).toBe(false);
  // The row offers the sign-in again.
  await expect(row(page, 'GitHub CLI').getByRole('button', { name: 'Sign in' })).toBeVisible();
  await app.close();
});

test('the first-run setup shows in Launcher, works without a project and can be skipped', async () => {
  fakeGh();
  const app = await launch(harness, { setup: true, env: { FAKE_CLAUDE_LOGGED_IN: 'no' } });
  const launcher = await app.firstWindow();
  const setup = launcher.getByRole('region', { name: 'Set up your environment' });
  await expect(setup).toBeVisible();
  await expect(launcher.getByText('Recent', { exact: true })).toBeHidden();
  await expect(row(launcher, 'Git')).toContainText('Not found');
  await expect(row(launcher, 'Claude Code')).toContainText('Not signed in');

  // A missing tool links to the official page its command comes from (D-150).
  await expect(row(launcher, 'Git')).toContainText(
    'Official instructions: git-scm.com/install/mac',
  );
  await row(launcher, 'Git').getByRole('button', { name: 'Install' }).click();
  await expect(launcher.getByRole('dialog')).toContainText('git-scm.com/install/mac');
  await launcher.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  // Sign-ins run with no project open. Claude Code's page gives a code; it goes in the card.
  await row(launcher, 'Claude Code').getByRole('button', { name: 'Sign in' }).click();
  await expect(launcher.getByRole('dialog')).toContainText('claude auth login');
  await launcher.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click();
  const signIn = card(launcher, 'Signing in to Claude Code');
  await expect(signIn.getByRole('status')).toHaveText('Waiting for you');
  await expect(signIn.getByRole('button', { name: 'Open the sign-in page' })).toBeVisible();
  await expect(signIn.getByRole('button', { name: 'Details' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await signIn.getByRole('textbox', { name: 'Code from the page' }).fill('abc#123');
  await signIn.getByRole('button', { name: 'Send' }).click();
  await expect(signIn.getByRole('status')).toHaveText('Done');
  expect(readFileSync(path.join(harness.root, 'claude-version.login'), 'utf8')).toBe('abc#123');
  await expect(row(launcher, 'Claude Code')).toContainText('Signed in as test@example.com');

  // Git is still missing: the setup can only be skipped.
  await setup.getByRole('button', { name: 'Skip for now' }).click();
  await expect(setup).toBeHidden();
  await expect(launcher.getByText('Recent', { exact: true })).toBeVisible();
  await app.close();

  // Skipped stays skipped; the Environment button brings it back.
  const again = await launch(harness, { setup: true });
  const next = await again.firstWindow();
  await expect(next.getByText('Recent', { exact: true })).toBeVisible();
  await expect(next.getByRole('region', { name: 'Set up your environment' })).toBeHidden();
  await next.getByRole('button', { name: 'Environment', exact: true }).click();
  await expect(next.getByRole('region', { name: 'Set up your environment' })).toBeVisible();
  await again.close();
});

test('the setup does not show when everything a session needs is there', async () => {
  realGit();
  const config = path.join(harness.root, 'gitconfig');
  writeFileSync(config, '[user]\n\tname = Test Person\n\temail = person@example.com\n');
  const app = await launch(harness, { setup: true, env: { GIT_CONFIG_GLOBAL: config } });
  const launcher = await app.firstWindow();
  await expect(launcher.getByText('Recent', { exact: true })).toBeVisible();
  await expect(launcher.getByRole('region', { name: 'Set up your environment' })).toBeHidden();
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
