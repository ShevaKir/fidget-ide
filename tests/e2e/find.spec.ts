import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const tree = (page: Page) => page.getByRole('tree', { name: 'Files' });

async function openFile(page: Page, name: string) {
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await tree(page)
    .getByRole('button', { name: new RegExp(`^${name.replace('.', '\\.')}`) })
    .click();
}

/** What the find highlights paint: every match and the current one. */
function painted(page: Page) {
  return page.evaluate(() => ({
    matches: CSS.highlights.get('file-find')?.size ?? 0,
    current: [...(CSS.highlights.get('file-find-current') ?? [])].map((range) => String(range)),
  }));
}

test('finds text in a file with Cmd/Ctrl+F and steps through the matches', async () => {
  const folder = harness.folder('a');
  const lines = Array.from({ length: 400 }, (_, index) => `const line${index} = ${index};`);
  lines[10] = 'const Needle = 1;';
  lines[200] = 'const needle = 2;';
  lines[390] = 'const NEEDLE = 3;';
  writeFileSync(path.join(folder, 'main.ts'), lines.join('\n'));
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFile(page, 'main.ts');
  await expect(page.getByText('const line0 = 0;')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+f');
  const field = page.getByRole('textbox', { name: 'Find in file' });
  await expect(field).toBeFocused();
  // Across the colored spans: "needle =" is split between tokens.
  await field.fill('needle =');
  const search = page.getByRole('search');
  await expect(search.getByText('1 of 3')).toBeVisible();
  await expect.poll(() => painted(page)).toEqual({ matches: 2, current: ['Needle ='] });

  await field.press('Enter');
  await expect(search.getByText('2 of 3')).toBeVisible();
  await expect.poll(async () => (await painted(page)).current).toEqual(['needle =']);
  // The second match is far down; the view scrolled to it.
  await expect(page.getByText('const needle = 2;')).toBeInViewport();

  await field.press('Shift+Enter');
  await field.press('Shift+Enter');
  await expect(search.getByText('3 of 3')).toBeVisible();

  await page.getByRole('button', { name: 'Match case' }).click();
  await expect(search.getByText('1 of 1')).toBeVisible();
  await field.fill('missing');
  await expect(search.getByText('No results')).toBeVisible();

  await field.press('Escape');
  await expect(search).toBeHidden();
  await expect.poll(() => painted(page)).toEqual({ matches: 0, current: [] });
  await app.close();
});

test('finds text in a Markdown preview', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'README.md'), '# Title\n\nSome **bold** words, some plain.\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFile(page, 'README.md');
  await expect(page.locator('article h1')).toHaveText('Title');

  await page.keyboard.press('ControlOrMeta+f');
  await page.getByRole('textbox', { name: 'Find in file' }).fill('some');
  await expect(page.getByRole('search').getByText('1 of 2')).toBeVisible();
  await app.close();
});

test("opens the diff editor's own find in the diff", async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'notes.txt'), 'first line\n');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  writeFileSync(path.join(folder, 'notes.txt'), 'first line\nsecond line\n');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFile(page, 'notes.txt');
  // The file opens as itself; its diff is a switch away (D-173).
  await page.getByRole('radio', { name: 'Changes', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Changes in notes.txt"]');
  await expect(frame.getByText('second line').first()).toBeVisible();

  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.getByRole('search')).toBeHidden();
  await expect(frame.locator('.find-widget.visible')).toBeVisible();
  await app.close();
});
