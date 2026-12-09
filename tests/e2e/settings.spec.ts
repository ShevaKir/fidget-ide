import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const settingsButton = (page: Page) =>
  page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button');
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab');
const notifications = (page: Page) => page.getByRole('region', { name: 'Notifications' });
/** A section from the menu of the settings tab (D-147). */
const openSection = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name })
    .click();

/** Width of the scroll bar a scrolling block gets in this window. */
function scrollbarWidth(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.overflow = 'scroll';
    probe.style.width = '100px';
    document.body.append(probe);
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  });
}

function zoomOf(app: ElectronApplication) {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => window.webContents.getZoomFactor()),
  );
}

test('the button on the left opens one settings tab', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));

  await settingsButton(page).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(settingsButton(page)).toHaveAttribute('aria-pressed', 'true');
  const count = await tabs(page).count();

  await tabs(page).first().click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeHidden();
  await settingsButton(page).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(tabs(page)).toHaveCount(count);
  // The language is chosen only here now.
  await expect(page.getByRole('contentinfo').getByRole('button', { name: 'UK' })).toHaveCount(0);
  await app.close();
});

test('the scale applies at once and survives a restart', async () => {
  let app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await settingsButton(page).click();

  await page
    .getByRole('radiogroup', { name: 'Interface scale' })
    .getByRole('radio', { name: '125%' })
    .click();
  await expect.poll(() => zoomOf(app)).toEqual([1.25]);
  await app.close();

  app = await launch(harness);
  await (await app.firstWindow()).getByText('Recent').waitFor();
  await expect.poll(() => zoomOf(app)).toEqual([1.25]);
  await app.close();
});

test('the scroll bar width applies at once and survives a restart', async () => {
  let app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  expect(await scrollbarWidth(page)).toBe(8);
  await settingsButton(page).click();

  await page
    .getByRole('radiogroup', { name: 'Scroll bar width' })
    .getByRole('radio', { name: '12' })
    .click();
  await expect.poll(() => scrollbarWidth(page)).toBe(12);
  await app.close();

  app = await launch(harness);
  const launcher = await app.firstWindow();
  await launcher.getByText('Recent').waitFor();
  await expect.poll(() => scrollbarWidth(launcher)).toBe(12);
  await app.close();
});

test('a switched off event sends no notification', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await settingsButton(page).click();
  await openSection(page, 'Notifications');
  const finished = notifications(page).getByRole('switch', { name: 'The agent finished' });
  await expect(finished).toHaveAttribute('aria-checked', 'true');
  await finished.click();
  await expect(finished).toHaveAttribute('aria-checked', 'false');

  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.isFocused = () => false;
  });
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('ping');
  await prompt.press('Enter');
  await expect(
    page.getByRole('log', { name: 'Session stream' }).getByText('pong', { exact: false }),
  ).toBeVisible();

  const recorded = await app.evaluate(
    () => (globalThis as { fidgetNotifications?: unknown[] }).fidgetNotifications ?? [],
  );
  expect(recorded).toEqual([]);
  await app.close();
});

test('hints follow their delay and can be turned off', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await settingsButton(page).click();
  const hints = page.getByRole('radiogroup', { name: 'Hints' });
  const filesButton = page.getByRole('button', { name: 'Files', exact: true });
  const hint = page.getByRole('tooltip', { name: /to open alongside/ });

  await hints.getByRole('radio', { name: '0.5 s' }).click();
  await filesButton.hover();
  await expect(hint).toBeVisible({ timeout: 1500 });

  await hints.getByRole('radio', { name: 'Off' }).click();
  await page.getByRole('heading', { name: 'Settings' }).hover();
  await expect(hint).toBeHidden();
  await filesButton.hover();
  await page.waitForTimeout(1000);
  await expect(hint).toBeHidden();
  await app.close();
});

test('the terminal takes its font size and shell from the settings', async () => {
  // No FIDGET_SHELL here: the shell comes from the setting.
  const app = await launch(harness, { env: { PS1: '$ ' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await settingsButton(page).click();
  await openSection(page, 'Terminal');
  const shell = page.getByRole('textbox', { name: 'Shell' });
  await expect(shell).toHaveAttribute('placeholder', /.+/);
  await shell.fill('/bin/bash');
  await shell.press('Enter');

  await app.evaluate(({ Menu, BrowserWindow }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('new-terminal');
    item?.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
  });
  await expect(page.getByRole('tab', { name: 'Terminal: bash' })).toBeVisible();
  const rows = page.locator('iframe[title="Terminal"]').contentFrame().locator('.xterm-rows');
  await expect(rows).toHaveCSS('font-size', '13px');

  // An open terminal follows the size at once.
  await settingsButton(page).click();
  await page
    .getByRole('radiogroup', { name: 'Font size' })
    .getByRole('radio', { name: '18' })
    .click();
  await page.getByRole('tab', { name: 'Terminal: bash' }).click();
  await expect(rows).toHaveCSS('font-size', '18px');
  await app.close();
});

test('the settings tab has a menu of sections and remembers the last one', async () => {
  const app = await launch(harness);
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.setSize(2200, 900);
  });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  await settingsButton(page).click();
  const menu = page.getByRole('navigation', { name: 'Settings', exact: true });
  await expect(menu.getByRole('button')).toHaveText([
    'General',
    'Notifications',
    'Terminal',
    'Environment',
    'Environment variables',
  ]);
  // One section at a time (D-147).
  await expect(page.getByRole('region', { name: 'General' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Font size' })).toHaveCount(0);
  await openSection(page, 'Terminal');
  await expect(menu.getByRole('button', { name: 'Terminal' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('radiogroup', { name: 'Font size' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Language' })).toHaveCount(0);

  // The section spans the rest of the work area (D-145).
  const section = await page.getByRole('region', { name: 'Terminal' }).boundingBox();
  const content = await page.getByRole('main').boundingBox();
  if (!section || !content) throw new Error('settings not laid out');
  expect(content.x + content.width - (section.x + section.width)).toBeLessThanOrEqual(2);

  // Closed and opened again, the tab shows the same section.
  await page
    .getByRole('tab', { name: 'Settings' })
    .locator('xpath=..')
    .getByRole('button', { name: 'Close' })
    .click();
  await expect(page.getByRole('tab', { name: 'Settings' })).toHaveCount(0);
  await settingsButton(page).click();
  await expect(page.getByRole('region', { name: 'Terminal' })).toBeVisible();
  await app.close();
});
