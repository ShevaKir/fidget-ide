import { expect, test, type Page } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const side = (page: Page, name: 'left' | 'right') =>
  page.getByRole('navigation', { name: name === 'left' ? 'Left tools' : 'Right tools' });
const tool = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name, exact: true });
const order = (page: Page, name: 'left' | 'right') =>
  side(page, name).getByRole('button').allTextContents();

test('drags a tool window to the other side, open, and keeps it there after a restart', async () => {
  const folder = harness.folder('a');
  let app = await launch(harness);
  let page = await openTrusted(app, await app.firstWindow(), folder);

  await tool(page, 'Changes').click();
  await expect(page.getByRole('region', { name: 'Changes' })).toBeVisible();
  // Dropped on the lower half of Git: right after it.
  const git = tool(page, 'Git');
  const box = await git.boundingBox();
  await tool(page, 'Changes').dragTo(git, {
    targetPosition: { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) - 4 },
  });
  await expect.poll(() => order(page, 'right')).toEqual([
    'Agent overview',
    'Git',
    'Changes',
    'Artifacts',
    'Terminal',
  ]);
  expect(await order(page, 'left')).toEqual(['Sessions', 'Files']);
  // An open window stays open on its new side.
  await expect(page.getByRole('region', { name: 'Changes' })).toBeVisible();
  await expect(tool(page, 'Changes')).toHaveAttribute('aria-pressed', 'true');

  await page.waitForTimeout(400);
  await app.close();
  app = await launch(harness);
  const launcher = await app.firstWindow();
  [page] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: /^a/ }).click(),
  ]);
  await expect.poll(() => order(page, 'right')).toContain('Changes');
  expect(await order(page, 'left')).toEqual(['Sessions', 'Files']);
  await app.close();
});

test('moves a tool window from its context menu', async () => {
  const folder = harness.folder('a');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await tool(page, 'Sessions').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect.poll(() => order(page, 'left')).toEqual(['Files', 'Sessions', 'Changes']);

  await tool(page, 'Terminal').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to the left side' }).click();
  await expect.poll(() => order(page, 'left')).toEqual([
    'Files',
    'Sessions',
    'Changes',
    'Terminal',
  ]);
  await app.close();
});
