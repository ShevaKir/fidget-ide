import { expect, test, type Page } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const statusBar = (page: Page) => page.getByRole('contentinfo');
/** The Claude Code row of the environment section, its details open (D-147). */
const section = (page: Page) => page.getByRole('listitem', { name: 'Claude Code' });
async function openDetails(page: Page) {
  const toggle = section(page).getByRole('button', { name: 'Details of Claude Code' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

async function open(env: Record<string, string>, folder = 'project') {
  const app = await launch(harness, { env });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder(folder));
  return { app, page };
}

test('the status bar points to the settings, where the update runs', async () => {
  const { app, page } = await open({
    FIDGET_CLAUDE_LATEST: '10.0.0',
    FAKE_CLAUDE_NEXT_VERSION: '10.0.0',
  });
  // The version stays as before; the mark next to it says an update exists.
  const hint = statusBar(page).getByRole('button', {
    name: 'Claude Code 9.9.9. Claude Code 10.0.0 is available',
  });
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Claude Code 9.9.9');

  await hint.click();
  await expect(section(page)).toBeInViewport();
  // The row shows the version; its details are open, since the status bar led here.
  await expect(section(page)).toContainText('9.9.9');
  await expect(
    section(page).getByRole('button', { name: 'Details of Claude Code' }),
  ).toHaveAttribute('aria-expanded', 'true');
  await expect(section(page)).toContainText('Homebrew · latest');
  await expect(section(page)).toContainText('Newest version10.0.0');

  await section(page).getByRole('button', { name: 'Update' }).click();
  const dialog = page.getByRole('dialog', { name: 'Update Claude Code?' });
  await expect(dialog).toContainText('claude update');
  await dialog.getByRole('button', { name: 'Update' }).click();

  // Its output stays in a terminal tab; when it ends, every window reads the version again.
  await expect(page.getByRole('tab', { name: /^Terminal:/ })).toBeVisible();
  await expect(
    statusBar(page).getByRole('button', { name: 'Claude Code 10.0.0. The newest version' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(hint).toBeHidden();
  await app.close();
});

test('the update dialog warns about running sessions', async () => {
  const { app, page } = await open({ FIDGET_CLAUDE_LATEST: '10.0.0', FAKE_CLAUDE_MODE: 'hang' });
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('work');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('working on it')).toBeVisible();

  await statusBar(page)
    .getByRole('button', { name: /is available/ })
    .click();
  // The count of running sessions is read when the check runs.
  await section(page).getByRole('button', { name: 'Check again' }).click();
  await section(page).getByRole('button', { name: 'Update' }).click();
  await expect(page.getByRole('dialog')).toContainText(
    '1 running session keeps the old version until restarted.',
  );
  await app.close();
});

test('an up-to-date CLI and a failed check stay quiet', async () => {
  let { app, page } = await open({});
  const current = statusBar(page).getByRole('button', {
    name: 'Claude Code 9.9.9. The newest version',
  });
  await expect(current).toBeVisible();
  await expect(statusBar(page).getByRole('button', { name: /is available/ })).toHaveCount(0);
  // A click on the version leads to the same settings section.
  await current.click();
  await expect(section(page)).toBeInViewport();
  await app.close();

  ({ app, page } = await open({ FIDGET_CLAUDE_LATEST: 'offline' }, 'other'));
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment' })
    .click();
  await openDetails(page);
  await expect(section(page)).toContainText('Could not check');
  await expect(statusBar(page).getByRole('button', { name: /is available/ })).toHaveCount(0);
  await app.close();
});

test('a stable Homebrew install shows how to move to latest', async () => {
  const { app, page } = await open({ FAKE_CLAUDE_CHANNEL: 'stable' });
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment' })
    .click();
  await openDetails(page);
  await expect(section(page)).toContainText('Homebrew · stable');
  await expect(section(page)).toContainText('brew install --cask claude-code@latest');
  await app.close();
});
