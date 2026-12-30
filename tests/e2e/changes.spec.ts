import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeLog, createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const changes = (page: Page) => page.getByRole('list', { name: 'Not staged', exact: true });
const staged = (page: Page) => page.getByRole('list', { name: 'Staged', exact: true });
const fileRow = (page: Page, name: string, list = changes(page)) =>
  list.getByRole('button', { name: new RegExp(`^.\\s*${name}`) });
const stage = (page: Page, name: string) =>
  page.getByRole('button', { name: `Stage ${name}`, exact: true });
const unstage = (page: Page, name: string) =>
  page.getByRole('button', { name: `Unstage ${name}`, exact: true });
const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });

async function openChanges(page: Page) {
  await page.getByRole('button', { name: 'Changes', exact: true }).click();
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

function git(folder: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
}

function gitRepo(folder: string) {
  git(folder, 'init', '-q');
  git(folder, 'config', 'user.email', 'test@example.com');
  git(folder, 'config', 'user.name', 'Test');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond line\n');
  mkdirSync(path.join(folder, 'src'));
  writeFileSync(path.join(folder, 'src', 'main.ts'), 'export const answer = 42;\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'init');
}

/** The trash is the user's own: tests delete for real instead. */
async function stubTrash(app: ElectronApplication) {
  await app.evaluate(({ shell }) => {
    const fs = process.getBuiltinModule('node:fs');
    shell.trashItem = async (file: string) => fs.rmSync(file, { recursive: true, force: true });
  });
}

const read = (folder: string, file: string) => readFileSync(path.join(folder, file), 'utf8');

test('shows what the session changed and reverts it with a confirmation', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);
  await expect(page.getByText('No changes.')).toBeVisible();

  // Changed outside the session: the window shows the whole working copy, as git does (D-143).
  writeFileSync(path.join(folder, 'src', 'main.ts'), 'export const answer = 43;\n');
  await send(page, 'edit notes.md');
  await expect(stream(page).getByText('edited notes.md')).toBeVisible();
  await expect(fileRow(page, 'notes.md')).toContainText('+1');
  await expect(fileRow(page, 'notes.md')).toContainText('−2');
  await expect(fileRow(page, 'main.ts')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Working copy' })).toHaveCount(0);

  // A click opens the review of the file in a temporary tab.
  await fileRow(page, 'notes.md').click();
  await expect(page.getByRole('tab', { name: 'Changes: notes.md' })).toBeVisible();
  await expect(fileRow(page, 'notes.md')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Line 1', { exact: true })).toBeVisible();
  await expect(page.getByText('+ edited by agent')).toBeVisible();
  await expect(page.getByText('- first line')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);

  // Staged from a terminal: a revert keeps it, like `git restore`.
  git(folder, 'add', 'notes.md');
  await expect(fileRow(page, 'notes.md', staged(page))).toContainText('+1');
  await expect(fileRow(page, 'notes.md')).toBeHidden();
  writeFileSync(path.join(folder, 'notes.md'), 'edited by agent\nand more\n');
  await page.getByRole('button', { name: 'Revert', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Revert notes.md?' });
  await expect(dialog).toContainText('Your git add stays');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(read(folder, 'notes.md')).toBe('edited by agent\nand more\n');
  await page.getByRole('button', { name: 'Revert', exact: true }).click();
  await dialog.getByRole('button', { name: 'Revert' }).click();
  await expect.poll(() => read(folder, 'notes.md')).toBe('edited by agent\n');
  // The staged version stays: the file is only in the Staged list again.
  await expect(fileRow(page, 'notes.md')).toBeHidden();
  await expect(fileRow(page, 'notes.md', staged(page))).toBeVisible();
  await app.close();
});

test('the review of a changed picture or document shows its preview', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const sample = new URL('../../samples/preview/images/gradient.webp', import.meta.url);
  copyFileSync(fileURLToPath(sample), path.join(folder, 'gradient.webp'));
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await fileRow(page, 'gradient.webp').click();
  await expect(page.getByRole('tab', { name: 'Changes: gradient.webp' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'gradient.webp' })).toBeVisible();
  await expect(page.getByText('320 × 200 px', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revert', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open the full diff' })).toHaveCount(0);
  await app.close();
});

test('a new file from the agent goes to the trash on revert', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  await stubTrash(app);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await send(page, 'edit src/fresh.ts');
  await fileRow(page, 'fresh.ts').click();
  await expect(page.getByRole('button', { name: 'Revert this code' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Revert', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Revert fresh.ts?' });
  await expect(dialog).toContainText('Git does not know this file');
  await dialog.getByRole('button', { name: 'Move to trash' }).click();
  await expect.poll(() => existsSync(path.join(folder, 'src', 'fresh.ts'))).toBe(false);
  await expect(page.getByTestId('changes').getByText('No changes.')).toBeVisible();
  await app.close();
});

test('explains a piece of code under it, outside any session', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await send(page, 'edit notes.md');
  await fileRow(page, 'notes.md').click();
  await expect(page.getByRole('button', { name: 'Ask to fix' })).toHaveCount(0);
  const before = claudeLog(harness).filter((entry) => entry['event'] === 'spawn').length;
  await page.getByRole('button', { name: 'What does this code do?' }).click();
  // A one-shot question (D-142): the answer sits under the hunk, the session hears nothing.
  const answer = page.getByRole('region', { name: 'Agent’s answer' });
  await expect(answer).toContainText('Fake answer in English about: File: notes.md');
  await expect(stream(page).getByText(/What does this code/)).toHaveCount(0);
  const spawns = claudeLog(harness).filter((entry) => entry['event'] === 'spawn');
  expect(spawns).toHaveLength(before + 1);
  expect(spawns.at(-1)?.['args']).toContain('--no-session-persistence');
  await answer.getByRole('button', { name: 'Close the answer' }).click();
  await expect(answer).toBeHidden();
  await app.close();
});

test('opens the full diff in the file tab, side by side or unified', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await send(page, 'edit notes.md');
  await fileRow(page, 'notes.md').dblclick();
  await expect(page.getByRole('tab', { name: 'notes.md', exact: true })).toBeVisible();
  // The diff takes the place of the temporary review tab.
  await expect(page.getByRole('tab', { name: 'Changes: notes.md' })).toBeHidden();
  // The tab shows the diff: its icon and the counts, which the review tab had too.
  await expect(page.getByRole('tab', { name: 'notes.md', exact: true })).toContainText('+1');
  await expect(page.getByRole('radio', { name: 'Changes' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const frame = page.frameLocator('iframe[title="Changes in notes.md"]');
  await expect(frame.getByText('edited by agent').first()).toBeVisible();
  await expect(frame.getByText('second line').first()).toBeVisible();
  await page.getByRole('radio', { name: 'Unified' }).click();
  await expect(frame.getByText('second line').first()).toBeVisible();

  // The file itself is one click away.
  await page.getByRole('radio', { name: 'Preview' }).click();
  await expect(page.getByRole('heading', { name: 'edited by agent' })).toBeHidden();
  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.getByText('edited by agent')).toBeVisible();
  await app.close();
});

test('a bar in the file view shows the old text and reverts its piece', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'src', 'main.ts'), 'export const answer = 43;\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Files' });
  await tree.getByRole('button', { name: /^src/ }).click();
  await tree.getByRole('button', { name: /^main\.ts/ }).click();
  await page.getByRole('radio', { name: 'Source' }).click();

  await page.getByRole('button', { name: 'Line 1 changed' }).click();
  const popover = page.getByRole('dialog', { name: 'Line 1 changed' });
  await expect(popover).toContainText('In the last commit:');
  await expect(popover).toContainText('export const answer = 42;');
  await popover.getByRole('button', { name: 'Revert this code' }).click();
  await page
    .getByRole('dialog', { name: 'Revert line 1?' })
    .getByRole('button', { name: 'Revert' })
    .click();
  await expect.poll(() => read(folder, 'src/main.ts')).toBe('export const answer = 42;\n');
  await expect(page.getByRole('button', { name: 'Line 1 changed' })).toBeHidden();
  await app.close();
});

test('a shown unchanged region folds back from either side of the diff', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
  writeFileSync(path.join(folder, 'long.txt'), lines.join('\n') + '\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'long');
  lines[0] = 'changed';
  lines[39] = 'changed too';
  writeFileSync(path.join(folder, 'long.txt'), lines.join('\n') + '\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await fileRow(page, 'long.txt').dblclick();
  // Both sides need room: in a narrow center, as on a CI runner's small screen, the diff turns
  // into one column. Hiding the side windows gives it the room.
  await openChanges(page);
  await page.getByRole('button', { name: 'Agent overview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Changes in long.txt"]');
  await expect(frame.locator('.original-in-monaco-diff-editor')).toBeVisible();
  await frame.locator('.diff-hidden-lines a').first().click();
  await expect(frame.locator('.original-in-monaco-diff-editor .fold-unchanged')).toBeVisible();
  await expect(frame.locator('.modified-in-monaco-diff-editor .fold-unchanged')).toBeVisible();
  await app.close();
});

test('the file footer keeps the name and the switches whole in a narrow window', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.setSize(900, 700);
  });
  await openChanges(page);

  await send(page, 'edit notes.md');
  await fileRow(page, 'notes.md').dblclick();
  await expect(page.getByRole('radio', { name: 'Changes', exact: true })).toBeChecked();

  const name = page.getByText('notes.md', { exact: true }).last();
  const clipped = await name.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const parent = element.parentElement?.getBoundingClientRect();
    return !parent || box.right > parent.right + 0.5;
  });
  expect(clipped).toBe(false);
  for (const option of ['Side by side', 'Unified', 'Preview', 'Source', 'Changes']) {
    const box = await page.getByRole('radio', { name: option, exact: true }).boundingBox();
    expect(box?.height ?? Infinity, option).toBeLessThan(32);
  }

  // Limits keep each label on one line.
  const limits = page.getByRole('region', { name: 'Limits' });
  const edge = await limits.boundingBox();
  for (const text of ['5 hours', '7 days']) {
    const box = await limits.getByText(text, { exact: true }).boundingBox();
    expect(box?.height ?? Infinity, text).toBeLessThan(24);
  }
  for (const reset of await limits.getByText(/^resets /).all()) {
    const box = await reset.boundingBox();
    expect((box?.x ?? Infinity) + (box?.width ?? 0)).toBeLessThanOrEqual(
      (edge?.x ?? 0) + (edge?.width ?? 0) + 0.5,
    );
  }
  await app.close();
});

test('splits each list into modified, new and deleted files that fold', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'changed\n');
  writeFileSync(path.join(folder, 'fresh.txt'), 'new\n');
  rmSync(path.join(folder, 'src', 'main.ts'));
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  const kind = (name: string, list = changes(page)) =>
    list.getByRole('list', { name, exact: true });
  await expect(fileRow(page, 'fresh.txt', kind('New'))).toBeVisible();
  await expect(fileRow(page, 'notes.md', kind('Modified'))).toBeVisible();
  await expect(fileRow(page, 'main.ts', kind('Deleted'))).toBeVisible();
  await expect(kind('Conflicts')).toBeHidden();
  // Modified files come before new ones.
  const top = async (name: string) => (await kind(name).boundingBox())?.y ?? 0;
  expect(await top('Modified')).toBeLessThan(await top('New'));

  // Every list hides and shows from its title.
  const title = (name: string) =>
    changes(page).getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
  await title('New').click();
  await expect(title('New')).toHaveAttribute('aria-expanded', 'false');
  await expect(fileRow(page, 'fresh.txt')).toBeHidden();
  await expect(fileRow(page, 'notes.md')).toBeVisible();
  await title('New').click();
  await expect(fileRow(page, 'fresh.txt')).toBeVisible();
  const notStaged = page.getByRole('button', { name: /^Not staged \d+$/ });
  await notStaged.click();
  await expect(changes(page)).toBeHidden();
  await notStaged.click();
  await expect(fileRow(page, 'notes.md')).toBeVisible();

  // Staged, a new file stays new.
  await stage(page, 'fresh.txt').click();
  await expect(fileRow(page, 'fresh.txt', kind('New', staged(page)))).toBeVisible();
  await expect(kind('New')).toBeHidden();
});

test('stages with + and −, then commits the staged files with the message', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'changed\n');
  writeFileSync(path.join(folder, 'src', 'main.ts'), 'export const answer = 43;\n');
  writeFileSync(path.join(folder, 'fresh.txt'), 'new\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  const commit = page.getByRole('button', { name: /^Commit( \d+ files?)?$/ });
  const message = page.getByRole('textbox', { name: 'Commit message' });
  await expect(staged(page)).toBeHidden();
  await expect(commit).toBeDisabled();
  await stage(page, 'notes.md').click();
  await stage(page, 'fresh.txt').click();
  await expect(fileRow(page, 'fresh.txt', staged(page))).toBeVisible();
  await expect(fileRow(page, 'fresh.txt')).toBeHidden();
  await expect(commit).toHaveText('Commit 2 files');
  await unstage(page, 'fresh.txt').click();
  await expect(fileRow(page, 'fresh.txt')).toBeVisible();
  await expect(commit).toHaveText('Commit 1 file');
  await expect.poll(() => git(folder, 'diff', '--cached', '--name-only')).toBe('notes.md\n');
  await stage(page, 'fresh.txt').click();
  await expect(commit).toBeDisabled();

  await message.fill('feat: notes and a fresh file');
  await message.press('ControlOrMeta+Enter');
  await expect(message).toHaveValue('');
  await expect
    .poll(() => git(folder, 'log', '-1', '--format=%s'))
    .toBe('feat: notes and a fresh file\n');
  expect(git(folder, 'show', '--name-only', '--format=', 'HEAD')).toBe('fresh.txt\nnotes.md\n');
  await expect(staged(page)).toBeHidden();
  await expect(fileRow(page, 'main.ts')).toBeVisible();
  expect(git(folder, 'status', '--porcelain')).toBe(' M src/main.ts\n');

  // The group buttons move everything at once.
  await page.getByRole('button', { name: 'Stage all' }).click();
  await expect(fileRow(page, 'main.ts', staged(page))).toBeVisible();
  await page.getByRole('button', { name: 'Unstage all' }).click();
  await expect(fileRow(page, 'main.ts')).toBeVisible();
  await expect.poll(() => git(folder, 'status', '--porcelain')).toBe(' M src/main.ts\n');
  await app.close();
});

test('a partly staged file is in both lists with its own counts', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'one\nsecond line\n');
  git(folder, 'add', 'notes.md');
  writeFileSync(path.join(folder, 'notes.md'), 'one\nsecond line\nthird\nfourth\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await expect(fileRow(page, 'notes.md', staged(page))).toContainText('+1');
  await expect(fileRow(page, 'notes.md', staged(page))).toContainText('−1');
  await expect(fileRow(page, 'notes.md')).toContainText('+2');
  await expect(fileRow(page, 'notes.md')).not.toContainText('−');
  await stage(page, 'notes.md').click();
  await expect(fileRow(page, 'notes.md')).toBeHidden();
  await expect.poll(() => git(folder, 'status', '--porcelain')).toBe('M  notes.md\n');
  await app.close();
});

test('asks the session to commit the staged files', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);
  await send(page, 'edit notes.md');
  await expect(stream(page).getByText('edited notes.md')).toBeVisible();
  writeFileSync(path.join(folder, 'other.txt'), 'x\n');

  const agent = page.getByRole('button', { name: 'Commit with agent' });
  await agent.click();
  await expect(stream(page).getByText('heard: Commit all changes.')).toBeVisible();

  await stage(page, 'notes.md').click();
  await page.getByRole('textbox', { name: 'Commit message' }).fill('docs: notes');
  await agent.click();
  await expect(
    stream(page).getByText('heard: Commit only: notes.md. Message: docs: notes'),
  ).toBeVisible();
  await app.close();
});

test('the agent writes the commit message from the staged diff', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'changed\n');
  writeFileSync(path.join(folder, 'other.txt'), 'x\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  const message = page.getByRole('textbox', { name: 'Commit message' });
  await stage(page, 'notes.md').click();
  await expect(fileRow(page, 'notes.md', staged(page))).toBeVisible();
  await page.getByRole('button', { name: 'Write the message with the agent' }).click();
  // The fake CLI names the files of the diff stat it was given.
  await expect(message).toHaveValue('chore: update notes.md');
  await app.close();
});

test('each hint waits anew, even right after another one', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'changed\n');
  writeFileSync(path.join(folder, 'fresh.txt'), 'new\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openChanges(page);

  await expect(fileRow(page, 'notes.md')).toBeVisible();
  await expect(fileRow(page, 'fresh.txt')).toBeVisible();
  // A real pointer sends many moves on the way; a jump can miss the hint or leave it open.
  const pointAt = async (name: string) => {
    const box = await stage(page, name).boundingBox();
    if (!box) throw new Error(`No + button for ${name}`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  };
  // From the upper row down: the first hint opens upwards and does not cover the second +.
  await pointAt('notes.md');
  // Hints wait 2 s: room for a busy machine.
  await expect(page.getByRole('tooltip', { name: 'Stage notes.md' })).toBeVisible({
    timeout: 10_000,
  });
  await pointAt('fresh.txt');
  await expect(page.getByRole('tooltip', { name: 'Stage notes.md' })).toBeHidden();
  await page.waitForTimeout(500);
  await expect(page.getByRole('tooltip', { name: 'Stage fresh.txt' })).toBeHidden();
  await expect(page.getByRole('tooltip', { name: 'Stage fresh.txt' })).toBeVisible({
    timeout: 10_000,
  });
  await app.close();
});
