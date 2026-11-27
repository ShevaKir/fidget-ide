import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { claudeLog, createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

/** Commits made by the app and by the tests need a name on any machine. */
const identity = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

function git(folder: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: folder,
    encoding: 'utf8',
    env: { ...process.env, ...identity },
  });
}

const statusBar = (page: Page) => page.getByRole('contentinfo');
const gitWindow = (page: Page) => page.getByRole('button', { name: 'Git', exact: true });

test('a folder without git gets a repository with the agent’s .gitignore', async () => {
  const folder = harness.folder('plain');
  writeFileSync(path.join(folder, 'package.json'), '{}\n');
  mkdirSync(path.join(folder, 'node_modules'));
  writeFileSync(path.join(folder, 'node_modules', 'dep.js'), '\n');
  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await expect(statusBar(page).getByRole('button', { name: 'No git' })).toBeVisible();
  await page.getByRole('button', { name: 'Changes', exact: true }).click();
  await expect(page.getByText('This folder is not under git')).toBeVisible();
  await page.getByRole('button', { name: 'Set up git' }).click();

  const branch = page.getByRole('textbox', { name: 'Default branch' });
  await branch.fill('trunk');
  await page.getByRole('button', { name: 'Write .gitignore with the agent' }).click();
  // The fake agent lists the folders it was shown, one line each.
  await expect(page.getByRole('textbox', { name: '.gitignore' })).toHaveValue(
    '# fake agent\nnode_modules/',
  );
  // A one-shot question, not a session: nothing to resume, no tab.
  const oneShot = claudeLog(harness).find((entry) => entry['event'] === 'spawn');
  expect(oneShot?.['args']).toContain('--no-session-persistence');
  await expect(page.getByRole('tab')).toHaveCount(1);

  await expect(page.getByRole('switch', { name: 'Make the first commit' })).toBeChecked();
  await page.getByRole('button', { name: 'Initialize repository' }).click();

  // No restart: the status bar, the Git window and the Changes window switch over.
  await expect(statusBar(page).getByRole('button', { name: 'trunk' })).toBeVisible();
  // No remote: nothing waits for push; the history is a tab.
  await expect(page.getByRole('list', { name: 'Not pushed' })).toBeHidden();
  await page.getByRole('button', { name: 'Full history' }).click();
  await expect(page.getByRole('tab', { name: 'Git history' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('Initial commit');
  expect(git(folder, 'show', '--name-only', '--format=', 'HEAD')).toBe(
    '.gitignore\npackage.json\n',
  );
  expect(readFileSync(path.join(folder, '.gitignore'), 'utf8')).toBe(
    '# fake agent\nnode_modules/\n',
  );
  writeFileSync(path.join(folder, 'package.json'), '{ "name": "x" }\n');
  await expect(
    page.getByRole('list', { name: 'Not staged', exact: true }).getByText('package.json'),
  ).toBeVisible();
  await app.close();
});

test('pushes, fetches and pulls from the Git window', async () => {
  const remote = harness.folder('remote.git');
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  const folder = harness.folder('project');
  git(folder, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(folder, 'a.txt'), 'a\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'first');
  git(folder, 'remote', 'add', 'origin', remote);

  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await expect(statusBar(page).getByRole('button', { name: 'main' })).toBeVisible();
  await statusBar(page).getByRole('button', { name: 'main' }).click();
  await expect(page.getByText('Push publishes it to origin')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Not pushed' })).toContainText('first');
  const pullButton = page.getByRole('button', { name: /^Pull/ });
  await expect(pullButton).toBeDisabled();

  await page.getByRole('button', { name: 'Push', exact: true }).click();
  await expect(page.getByText('origin/main')).toBeVisible();
  expect(git(remote, 'log', '--format=%s', 'main')).toBe('first\n');

  // A commit from a terminal shows up and waits to be pushed.
  writeFileSync(path.join(folder, 'a.txt'), 'b\n');
  git(folder, 'commit', '-q', '-am', 'second');
  await expect(page.getByRole('button', { name: 'Push 1' })).toBeVisible();
  await expect(statusBar(page)).toContainText('↑1');
  const outgoing = page.getByRole('list', { name: 'Not pushed' });
  await expect(outgoing.getByRole('listitem')).toHaveCount(1);
  await expect(outgoing).toContainText('second');
  await page.getByRole('button', { name: 'Push 1' }).click();
  await expect(page.getByRole('button', { name: 'Push', exact: true })).toBeVisible();
  await expect(outgoing).toBeHidden();
  expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('second\n');

  // Someone else pushes; fetch counts it, pull brings it.
  const other = path.join(harness.root, 'other');
  git(harness.root, 'clone', '-q', remote, other);
  writeFileSync(path.join(other, 'c.txt'), 'c\n');
  git(other, 'add', '.');
  git(other, 'commit', '-q', '-m', 'from elsewhere');
  git(other, 'push', '-q');
  await page.getByRole('button', { name: 'Check the remote for new commits' }).click();
  await expect(page.getByRole('button', { name: 'Pull 1' })).toBeVisible();
  const incoming = page.getByRole('list', { name: 'New on the remote' });
  await expect(incoming).toContainText('from elsewhere');
  // The group folds away and opens again.
  await page.getByRole('button', { name: /New on the remote/ }).click();
  await expect(incoming).toBeHidden();
  await page.getByRole('button', { name: /New on the remote/ }).click();
  await page.getByRole('button', { name: 'Pull 1' }).click();
  await expect(incoming).toBeHidden();
  await page.getByRole('button', { name: 'Full history' }).click();
  await expect(
    page.getByRole('list', { name: 'History' }).getByRole('listitem').first(),
  ).toContainText('from elsewhere');
  await app.close();
});

test('shows git’s own words when a push fails', async () => {
  const folder = harness.folder('project');
  git(folder, 'init', '-q', '-b', 'main');
  git(folder, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(folder, 'remote', 'add', 'origin', path.join(harness.root, 'missing.git'));
  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await gitWindow(page).click();
  await page.getByRole('button', { name: 'Push', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('missing.git');
  await app.close();
});
