import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import path from 'node:path';
import {
  claudeLog,
  createHarness,
  launch,
  openTrusted,
  trackPageErrors,
  type Harness,
} from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

/** A plain shell, so the user's profile and prompt do not shape the output. */
const env = { FIDGET_SHELL: '/bin/sh', PS1: '$ ' };

/** Ctrl+` is a menu accelerator; the test clicks the same menu item. */
async function newTerminal(app: ElectronApplication) {
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('new-terminal');
    item?.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
  });
}

const terminalTabs = (page: Page) => page.getByRole('tab', { name: /^Terminal:/ });
/** The close button sits next to the tab, not inside it. */
const closeButton = (page: Page) =>
  terminalTabs(page).first().locator('xpath=..').getByRole('button', { name: 'Close' });
const screen = (page: Page, index = 0) =>
  page.locator('iframe[title="Terminal"]').nth(index).contentFrame().locator('.xterm-rows');

async function type(page: Page, index: number, text: string) {
  await page
    .locator('iframe[title="Terminal"]')
    .nth(index)
    .contentFrame()
    .locator('.xterm')
    .click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test.skip(process.platform === 'win32', 'The tests drive /bin/sh');

test('a terminal tab runs a shell in the project folder and keeps its output', async () => {
  const folder = harness.folder('project');
  const app = await launch(harness, { env });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  // xterm adds <style> elements: in its frame the CSP allows them, nothing is blocked.
  const errors = trackPageErrors(page);

  await newTerminal(app);
  await expect(terminalTabs(page)).toHaveCount(1);
  await type(page, 0, 'echo answer-$((6*7)); pwd');
  await expect(screen(page, 0)).toContainText('answer-42');
  await expect(screen(page, 0)).toContainText(path.basename(folder));

  // A second terminal; the first keeps what it printed while hidden.
  // The header button, next to "New session", does the same.
  await page.getByRole('button', { name: 'New terminal' }).click();
  await expect(terminalTabs(page)).toHaveCount(2);
  await type(page, 1, 'echo second-terminal');
  await expect(screen(page, 1)).toContainText('second-terminal');
  await terminalTabs(page).first().click();
  await expect(screen(page, 0)).toContainText('answer-42');

  expect(errors).toEqual([]);

  // The tab names the program in the foreground; closing a busy one asks first.
  await type(page, 0, 'sleep 30');
  await expect(terminalTabs(page).first()).toHaveAccessibleName('Terminal: sleep', {
    timeout: 5000,
  });
  await closeButton(page).click();
  await expect(page.getByRole('dialog', { name: 'Close the terminal?' })).toContainText('sleep');
  await page.getByRole('button', { name: 'Close and stop' }).click();
  await expect(terminalTabs(page)).toHaveCount(1);

  // An idle shell closes without a question.
  await closeButton(page).click();
  await expect(terminalTabs(page)).toHaveCount(0);
  await app.close();
});

test('continue in terminal stops the session process and resumes it in a tab', async () => {
  const folder = harness.folder('project');
  const app = await launch(harness, { env });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('ping');
  await prompt.press('Enter');
  await expect(page.getByRole('log', { name: 'Session stream' })).toContainText('pong');

  // The button lives in the panel under the tabs, not in the tab bar (D-128).
  const toolbar = page.getByRole('toolbar');
  await expect(
    page.getByRole('tablist').getByRole('button', { name: 'Continue in terminal' }),
  ).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'Continue in terminal' }).click();
  await expect(terminalTabs(page)).toHaveCount(1);
  await expect(terminalTabs(page)).toHaveAttribute('aria-selected', 'true');
  await expect(screen(page)).toContainText('--resume');
  await expect
    .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'))
    .toBe(true);
  // The fake CLI started again with --resume, this time in the terminal.
  await expect
    .poll(() =>
      claudeLog(harness).some(
        (entry) =>
          entry['event'] === 'spawn' &&
          (entry['args'] as string[]).includes('--resume') &&
          !(entry['args'] as string[]).includes('-p'),
      ),
    )
    .toBe(true);
  await app.close();
});
