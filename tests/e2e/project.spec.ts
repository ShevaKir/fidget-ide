import { expect, test, type Page } from '@playwright/test';
import {
  createHarness,
  launch,
  openTrusted,
  stubFolderDialog,
  trackPageErrors,
  type Harness,
} from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pressed = (page: Page) =>
  page
    .locator('nav button[aria-pressed="true"]')
    .allTextContents()
    .then((names) => names.sort());

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2);
  await page.mouse.move(from.x + dx, from.y + dy);
  await page.mouse.up();
}

async function centerOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`Nothing to drag: ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('a click switches tool windows on its side', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await tool(page, 'Files').click();
  expect(await pressed(page)).toEqual(['Agent overview', 'Files']);

  await tool(page, 'Files').click();
  expect(await pressed(page)).toEqual(['Agent overview']);
  await app.close();
});

test('Cmd or Ctrl click opens windows side by side', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await tool(page, 'Git').click({ modifiers: ['ControlOrMeta'] });
  expect(await pressed(page)).toEqual(['Agent overview', 'Git', 'Sessions']);
  await expect(page.getByRole('region', { name: 'Git' })).toBeVisible();

  await tool(page, 'Git').click();
  expect(await pressed(page)).toEqual(['Git', 'Sessions']);
  await app.close();
});

test('shows the side-by-side hint without page errors', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const errors = trackPageErrors(page);

  // Hover is unreliable while parallel test windows fight for OS focus; focus shows the same tooltip.
  await tool(page, 'Files').focus();
  await expect(page.getByText('+click to open alongside').first()).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('one window per folder, including through symlinks', async () => {
  const folder = harness.folder('a');
  const link = harness.link('link-a', folder);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await stubFolderDialog(app, link);
  await page.evaluate(() => window.fidget.openFolderDialog());
  await page.evaluate((target) => window.fidget.openProject(target), folder);

  expect(app.windows()).toHaveLength(1);
  await app.close();
});

test('restores open windows and panel sizes after a restart', async () => {
  const folder = harness.folder('a');
  let app = await launch(harness);
  let page = await openTrusted(app, await app.firstWindow(), folder);

  await tool(page, 'Git').click({ modifiers: ['ControlOrMeta'] });
  const sessions = page.getByRole('region', { name: 'Sessions' });
  const inspector = page.getByRole('region', { name: 'Agent overview' });
  const widthBefore = (await sessions.boundingBox())?.width ?? 0;
  const heightBefore = (await inspector.boundingBox())?.height ?? 0;

  await drag(page, await centerOf(page, '[role=separator][aria-orientation=vertical]'), 60, 0);
  await drag(page, await centerOf(page, '[role=separator][aria-orientation=horizontal]'), 0, -100);

  const widthAfter = (await sessions.boundingBox())?.width ?? 0;
  const heightAfter = (await inspector.boundingBox())?.height ?? 0;
  expect(widthAfter).toBeGreaterThan(widthBefore + 40);
  expect(heightAfter).toBeLessThan(heightBefore - 60);

  await page.waitForTimeout(400);
  await app.close();

  app = await launch(harness);
  const launcher = await app.firstWindow();
  [page] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: /^a/ }).click(),
  ]);
  await page.getByRole('region', { name: 'Git' }).waitFor();

  const widthRestored = (await page.getByRole('region', { name: 'Sessions' }).boundingBox())?.width;
  const heightRestored = (await page.getByRole('region', { name: 'Agent overview' }).boundingBox())
    ?.height;
  expect(Math.abs((widthRestored ?? 0) - widthAfter)).toBeLessThan(3);
  expect(Math.abs((heightRestored ?? 0) - heightAfter)).toBeLessThan(3);
  await app.close();
});

test('switches language everywhere and keeps it after a restart', async () => {
  const first = harness.folder('a');
  const second = harness.folder('b');
  let app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), first);
  await stubFolderDialog(app, second);
  const [other] = await Promise.all([
    app.waitForEvent('window'),
    page.evaluate(() => window.fidget.openFolderDialog()),
  ]);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('radiogroup', { name: 'Language' })
    .getByRole('radio', { name: 'Українська' })
    .click();
  await expect(tool(page, 'Файли')).toBeVisible();
  await expect(other.getByText('Довіряєш цій папці?')).toBeVisible();
  await app.close();

  app = await launch(harness);
  await expect((await app.firstWindow()).getByText('Нещодавні')).toBeVisible();
  await app.close();
});
