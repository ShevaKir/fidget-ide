import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { claudeLog, createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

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

/** first (root) → second on main, a side branch, then a merge. */
function repository(folder: string) {
  git(folder, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(folder, 'a.txt'), 'alpha\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'first');
  writeFileSync(path.join(folder, 'a.txt'), 'alpha\nbeta\n');
  writeFileSync(path.join(folder, 'b.txt'), 'bee\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'second\n\nAdds beta and a new file.');
  git(folder, 'checkout', '-q', '-b', 'side');
  writeFileSync(path.join(folder, 'side.txt'), 'side\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'on the side');
  git(folder, 'checkout', '-q', 'main');
  git(folder, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  // The working copy differs from every commit: the diff must come from the commit.
  writeFileSync(path.join(folder, 'a.txt'), 'dirty\n');
}

async function openHistory(page: Page) {
  await page.getByRole('contentinfo').getByRole('button', { name: 'main' }).click();
  await page.getByRole('button', { name: 'Full history' }).click();
  return page.getByRole('list', { name: 'History' });
}

const files = (page: Page) => page.getByRole('list', { name: 'Files of the commit' });

test('opens a commit from the history with its files and the diff of exactly that commit', async () => {
  const folder = harness.folder('project');
  repository(folder);
  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const history = await openHistory(page);

  await history.getByRole('button', { name: /^second/ }).click();
  const hash = git(folder, 'rev-parse', 'HEAD~1').trim();
  await expect(page.getByRole('tab', { name: `Commit ${hash.slice(0, 7)}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'second' })).toBeVisible();
  await expect(page.getByText('Adds beta and a new file.')).toBeVisible();
  await expect(page.getByText(hash)).toBeVisible();
  await expect(files(page).getByRole('button')).toHaveCount(2);
  await expect(files(page).getByRole('button', { name: /a\.txt/ })).toContainText('+1');
  await expect(files(page).getByRole('button', { name: /b\.txt/ })).toContainText('+1');

  // The first file is shown at once: its text as of the commit, not the working copy.
  const frame = page.frameLocator('iframe[title="Changes in a.txt"]');
  await expect(frame.getByText('beta').first()).toBeVisible({ timeout: 15_000 });
  await expect(frame.getByText('dirty')).toHaveCount(0);
  await files(page)
    .getByRole('button', { name: /b\.txt/ })
    .click();
  await expect(
    page.frameLocator('iframe[title="Changes in b.txt"]').getByText('bee').first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole('radio', { name: 'Unified' }).click();
  await expect(page.getByRole('radio', { name: 'Unified' })).toBeChecked();

  // The first commit has no parent, the merge two; both open.
  await page.getByRole('tab', { name: 'Git history' }).click();
  await history.getByRole('button', { name: /^first/ }).click();
  await expect(page.getByText('None: the first commit of the repository')).toBeVisible();
  await expect(files(page).getByRole('button', { name: /a\.txt/ })).toContainText('+1');
  await page.getByRole('tab', { name: 'Git history' }).click();
  await history.getByRole('button', { name: /^merge side/ }).click();
  await expect(page.getByText(/A merge of \w{7}, \w{7}/)).toBeVisible();
  await expect(files(page).getByRole('button')).toHaveCount(1);
  await expect(files(page)).toContainText('side.txt');
  await app.close();
});

test('explains a commit in its tab without a session', async () => {
  const folder = harness.folder('project');
  repository(folder);
  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const history = await openHistory(page);
  await history.getByRole('button', { name: /^second/ }).click();
  const tabs = await page.getByRole('tab').count();

  await page.getByRole('button', { name: 'What did this commit change?' }).click();
  const answer = page.getByRole('region', { name: 'Agent’s answer' });
  await expect(answer).toContainText('Fake answer in English about: Commit message:');
  await expect(answer.locator('strong')).toHaveText('Fake answer');
  // A one-shot question (D-142): no session tab, nothing saved to resume.
  await expect(page.getByRole('tab')).toHaveCount(tabs);
  const spawn = claudeLog(harness).findLast((entry) => entry['event'] === 'spawn');
  expect(spawn?.['args']).toContain('--no-session-persistence');
  const input = claudeLog(harness).findLast((entry) => entry['event'] === 'oneshot');
  expect(input?.['input']).toContain('Adds beta and a new file.');
  expect(input?.['input']).toContain('+beta');
  await app.close();
});

test('opens a commit waiting for push from the Git window', async () => {
  const remote = harness.folder('remote.git');
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  const folder = harness.folder('project');
  git(folder, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(folder, 'a.txt'), 'a\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'not pushed yet');
  git(folder, 'remote', 'add', 'origin', remote);
  const app = await launch(harness, { env: identity });
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await page.getByRole('contentinfo').getByRole('button', { name: 'main' }).click();
  await page
    .getByRole('list', { name: 'Not pushed' })
    .getByRole('button', { name: /not pushed yet/ })
    .click();
  await expect(page.getByRole('heading', { name: 'not pushed yet' })).toBeVisible();
  await expect(files(page)).toContainText('a.txt');
  await app.close();
});
