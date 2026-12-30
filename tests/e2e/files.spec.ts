import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const tree = (page: Page) => page.getByRole('tree', { name: 'Files' });
/** The name starts the row's label; marks and the git letter follow it. */
const row = (page: Page, name: string) =>
  tree(page).getByRole('button', {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`),
  });
const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });

async function openFiles(page: Page) {
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await tree(page).waitFor();
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

function gitRepo(folder: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(folder, '.gitignore'), 'build\n');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond line\n');
  mkdirSync(path.join(folder, 'src'));
  writeFileSync(path.join(folder, 'src', 'main.ts'), 'export const answer = 42;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  mkdirSync(path.join(folder, 'build'));
  writeFileSync(path.join(folder, 'build', 'out.js'), 'x');
  writeFileSync(path.join(folder, '.env'), 'A=1');
}

/** The trash is the user's own: tests delete for real instead. */
async function stubTrash(app: ElectronApplication) {
  await app.evaluate(({ shell }) => {
    const fs = process.getBuiltinModule('node:fs');
    shell.trashItem = async (file: string) => fs.rmSync(file, { recursive: true, force: true });
  });
}

test('shows everything, hidden and ignored files and .git too, ignored ones dimmed', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  for (const name of ['.git', 'build', 'src', '.env', '.gitignore', 'notes.md']) {
    await expect(row(page, name)).toBeVisible();
  }
  await expect(row(page, 'build')).toHaveAttribute('data-ignored', 'true');
  await expect(row(page, '.git')).toHaveAttribute('data-ignored', 'true');
  await expect(row(page, 'notes.md')).toHaveAttribute('data-ignored', 'false');
  // Folders first, in order.
  const names = await tree(page).getByRole('button').allTextContents();
  expect(names.slice(0, 3)).toEqual(['.git', 'build', 'src']);
  await app.close();
});

test('a file with uncommitted edits opens as itself, with its diff one click away', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nedited by hand\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await expect(row(page, 'notes.md')).toHaveAttribute('data-git', 'modified');
  await row(page, 'notes.md').dblclick();
  await expect(page.getByRole('radio', { name: 'Preview', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Changes', exact: true }).click();
  await expect(page.getByText(/^Changed by/)).toHaveCount(0);
  await row(page, 'src').click();
  await row(page, 'main.ts').dblclick();
  await expect(page.getByRole('radio', { name: 'Changes', exact: true })).toHaveCount(0);

  // The tab keeps its diff while another one is active; a click in the tree shows the file.
  await page.getByRole('tab', { name: 'notes.md' }).click();
  await expect(page.getByRole('radio', { name: 'Changes', exact: true })).toBeChecked();
  await row(page, 'notes.md').click();
  await expect(page.getByRole('radio', { name: 'Preview', exact: true })).toBeChecked();
  await app.close();
});

test('colors and marks a file the agent edits, and warns when two sessions edit it', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await send(page, 'edit notes.md');
  await expect(stream(page).getByText('edited notes.md')).toBeVisible();
  await expect(row(page, 'notes.md')).toHaveAttribute('data-git', 'modified');
  await expect(
    row(page, 'notes.md').getByRole('img', { name: /^Changed by session/ }),
  ).toBeVisible();

  // A file in a folder nobody expanded still colors the folder.
  await send(page, 'edit src/fresh.ts');
  await expect(stream(page).getByText('edited src/fresh.ts')).toBeVisible();
  await expect(row(page, 'src')).toHaveAttribute('data-git', 'untracked');

  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await send(page, 'edit notes.md');
  await expect(row(page, 'notes.md').getByRole('img', { name: /several sessions/ })).toBeVisible();
  await app.close();
});

test('opens a file read-only in one temporary tab, double click keeps it', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);
  const tabs = page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab');
  const before = await tabs.count();

  await row(page, 'notes.md').click();
  await expect(page.getByText('second line')).toBeVisible();
  await expect(page.getByText('read-only')).toBeVisible();
  await expect(tabs).toHaveCount(before + 1);

  await row(page, '.gitignore').click();
  await expect(tabs).toHaveCount(before + 1);
  await expect(page.getByRole('tab', { name: '.gitignore' })).toBeVisible();

  await row(page, '.gitignore').dblclick();
  await row(page, 'notes.md').click();
  await expect(tabs).toHaveCount(before + 2);
  // Opened unchanged, it stays on the file when an edit comes.
  await expect(page.getByText('second line')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Preview' })).toBeChecked();

  // The view follows the file on disk.
  writeFileSync(path.join(folder, 'notes.md'), 'changed outside\n');
  await expect(page.getByText('changed outside')).toBeVisible();
  await app.close();
});

test('marks lines changed since the last commit, staged ones too', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond, edited\nthird, new\n');
  execFileSync('git', ['add', 'notes.md'], { cwd: folder });
  writeFileSync(path.join(folder, 'src', 'fresh.ts'), 'a\nb\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'notes.md').click();
  // Markdown opens as a page; the bars are next to its source.
  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.getByRole('button', { name: 'Line 2 changed' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Line 3 added' })).toBeVisible();

  // The agent removes a line: the marks follow the file.
  writeFileSync(path.join(folder, 'notes.md'), 'first line\n');
  await expect(page.getByRole('button', { name: 'Lines removed after line 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Line 3 added' })).toBeHidden();

  await row(page, 'src').click();
  await row(page, 'fresh.ts').click();
  await expect(page.getByRole('button', { name: 'Lines 1–2 added' })).toBeVisible();

  await row(page, 'build').click();
  await row(page, 'out.js').click();
  await expect(page.getByText('x', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /added|changed|removed/ })).toHaveCount(0);
  await app.close();
});

test('creates, renames, copies and trashes files', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness);
  await stubTrash(app);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await page.getByRole('button', { name: 'New file' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('todo.txt');
  await page.getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect(row(page, 'todo.txt')).toBeVisible();
  expect(existsSync(path.join(folder, 'todo.txt'))).toBe(true);

  await row(page, 'todo.txt').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('done.txt');
  await page.getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect(row(page, 'done.txt')).toBeVisible();
  expect(existsSync(path.join(folder, 'todo.txt'))).toBe(false);

  await row(page, 'done.txt').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy', exact: true }).click();
  await row(page, 'src').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Paste' }).click();
  await expect.poll(() => existsSync(path.join(folder, 'src', 'done.txt'))).toBe(true);
  await row(page, 'done.txt').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Paste' }).click();
  await expect.poll(() => existsSync(path.join(folder, 'done copy.txt'))).toBe(true);

  await row(page, 'done copy.txt').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect(row(page, 'done copy.txt')).toBeHidden();
  expect(existsSync(path.join(folder, 'done copy.txt'))).toBe(false);
  await app.close();
});

test('finds a file by name and mentions it in the prompt', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });

  await page.getByRole('searchbox', { name: 'Search files' }).fill('main');
  const result = page.getByRole('list', { name: 'Search results' }).getByRole('listitem');
  await expect(result).toHaveCount(1);
  await expect(result).toContainText('main.ts');

  // A drag under load can start before the row settles; each try starts from an empty prompt.
  await expect(async () => {
    await prompt.fill('');
    await result.dragTo(prompt);
    await expect(prompt).toHaveValue('@src/main.ts ', { timeout: 1000 });
  }).toPass();

  await page.getByRole('searchbox', { name: 'Search files' }).fill('');
  await row(page, 'notes.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Mention in prompt' }).click();
  await expect(prompt).toHaveValue('@src/main.ts @notes.md ');
  await app.close();
});

test('expands and collapses a folder with everything inside', async () => {
  const folder = harness.folder('a');
  gitRepo(folder);
  mkdirSync(path.join(folder, 'src', 'deep', 'deeper'), { recursive: true });
  writeFileSync(path.join(folder, 'src', 'deep', 'deeper', 'bottom.ts'), '');
  mkdirSync(path.join(folder, 'build', 'skipped'), { recursive: true });
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'src').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Expand all inside' }).click();
  await expect(row(page, 'bottom.ts')).toBeVisible();

  // Ignored folders stay closed, so `node_modules` does not flood the tree.
  await row(page, 'build').click({ modifiers: ['Alt'] });
  await expect(row(page, 'out.js')).toBeVisible();
  await expect(row(page, 'skipped')).toHaveAttribute('aria-expanded', 'false');

  await row(page, 'src').click({ modifiers: ['Alt'] });
  await expect(row(page, 'main.ts')).toBeHidden();
  await row(page, 'src').click();
  await expect(row(page, 'deep')).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: 'Collapse all' }).click();
  await expect(row(page, 'out.js')).toBeHidden();
  await expect(row(page, 'deep')).toBeHidden();
  await app.close();
});

test('follows folders deleted and recreated outside, also after a collapse', async () => {
  const folder = harness.folder('a');
  mkdirSync(path.join(folder, 'out', 'gen'), { recursive: true });
  writeFileSync(path.join(folder, 'out', 'gen', 'old.stl'), '');
  mkdirSync(path.join(folder, 'copy'));
  writeFileSync(path.join(folder, 'copy', 'f.txt'), '');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  // A folder that was expanded once and collapsed: its deletion still reaches the tree.
  await row(page, 'copy').click();
  await expect(row(page, 'f.txt')).toBeVisible();
  await row(page, 'copy').click();
  await expect(row(page, 'f.txt')).toBeHidden();
  rmSync(path.join(folder, 'copy'), { recursive: true });
  await expect(row(page, 'copy')).toBeHidden();

  // An expanded folder deleted and written again by a build: new files show up, also later ones.
  await row(page, 'out').click();
  await row(page, 'gen').click();
  await expect(row(page, 'old.stl')).toBeVisible();
  rmSync(path.join(folder, 'out', 'gen'), { recursive: true });
  mkdirSync(path.join(folder, 'out', 'gen'));
  writeFileSync(path.join(folder, 'out', 'gen', 'new.stl'), '');
  await expect(row(page, 'new.stl')).toBeVisible();
  await expect(row(page, 'old.stl')).toBeHidden();
  writeFileSync(path.join(folder, 'out', 'gen', 'later.stl'), '');
  await expect(row(page, 'later.stl')).toBeVisible();

  // Deleted long enough for the tree to drop it, then created again: the parent shows it.
  rmSync(path.join(folder, 'out', 'gen'), { recursive: true });
  await expect(row(page, 'gen')).toBeHidden();
  mkdirSync(path.join(folder, 'out', 'gen'));
  writeFileSync(path.join(folder, 'out', 'gen', 'again.stl'), '');
  await expect(row(page, 'gen')).toBeVisible();
  await row(page, 'gen').click();
  await expect(row(page, 'again.stl')).toBeVisible();
  await app.close();
});

test('shows what was created in a folder while it was collapsed, and refreshes by hand', async () => {
  const folder = harness.folder('a');
  mkdirSync(path.join(folder, 'src', 'inner'), { recursive: true });
  writeFileSync(path.join(folder, 'src', 'inner', 'old.ts'), '');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  // Expanded once, then collapsed: nobody watches it, the agent writes inside meanwhile.
  await row(page, 'src').click();
  await row(page, 'inner').click();
  await expect(row(page, 'old.ts')).toBeVisible();
  await row(page, 'inner').click();
  await row(page, 'src').click();
  await expect(row(page, 'inner')).toBeHidden();
  mkdirSync(path.join(folder, 'src', 'made-by-agent', 'deep'), { recursive: true });
  writeFileSync(path.join(folder, 'src', 'inner', 'new.ts'), '');
  await row(page, 'src').click();
  await expect(row(page, 'made-by-agent')).toBeVisible();
  await row(page, 'inner').click();
  await expect(row(page, 'new.ts')).toBeVisible();

  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(row(page, 'new.ts')).toBeVisible();
  await expect(row(page, 'made-by-agent')).toBeVisible();
  await app.close();
});

test('opens a large folder quickly', async () => {
  const folder = harness.folder('big');
  const many = path.join(folder, 'many');
  mkdirSync(many);
  for (let index = 0; index < 5000; index += 1) {
    writeFileSync(path.join(many, `file-${index}.txt`), '');
  }
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  const started = Date.now();
  await row(page, 'many').click();
  await expect(row(page, 'file-0.txt')).toBeVisible();
  expect(Date.now() - started).toBeLessThan(3000);
  // Only the rows on screen exist.
  expect(await tree(page).getByRole('button').count()).toBeLessThan(200);
  await app.close();
});
