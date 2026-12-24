import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import {
  claudeLog,
  createHarness,
  launch,
  openFromLauncher,
  openTrusted,
  type Harness,
} from './support/app';

const URL = 'https://claude.ai/artifact/FakePage';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });
const cards = (page: Page) => stream(page).getByRole('region', { name: 'Artifact: Test report' });
const list = (page: Page) => page.getByRole('list', { name: 'This project' });
const ask = (page: Page, action: string) =>
  page.getByRole('region', { name: new RegExp(`^${action} (an|the) artifact`) });

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

async function open(env: Record<string, string> = {}): Promise<[ElectronApplication, Page]> {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'artifact', ...env } });
  return [app, await openTrusted(app, await app.firstWindow(), harness.folder('project'))];
}

async function createArtifact(page: Page) {
  await send(page, 'make a report');
  await ask(page, 'Create').getByRole('button', { name: 'Create' }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(stream(page).getByText('artifact step 1 done')).toBeVisible();
}

/** Opens the confirmation from the "More actions" menu of a card. */
async function askDelete(page: Page, card: Locator) {
  await card.getByRole('button', { name: 'More actions: Test report' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
}

const showWindow = (page: Page) =>
  page
    .getByRole('navigation', { name: 'Right tools' })
    .getByRole('button', { name: 'Artifacts' })
    .click();

test('asks in plain words and shows a card for a new page and for its update', async () => {
  const [app, page] = await open();
  await send(page, 'make a report');
  const create = ask(page, 'Create');
  await expect(create).toContainText('report.html');
  await expect(create).toContainText('At first only you can see it.');
  await expect(create).not.toContainText('__artifact');
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(cards(page)).toContainText('Artifact created · Only you can see it');

  await expect(stream(page).getByText('artifact step 1 done')).toBeVisible();
  await send(page, 'update it');
  const update = ask(page, 'Update');
  await expect(update).toContainText('Test report');
  await update.getByRole('button', { name: 'Update' }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).last()).toContainText('Artifact updated');
  await expect(cards(page).last()).toContainText('v2');
  await expect(cards(page).last()).not.toContainText('Only you');

  await cards(page).last().getByRole('button', { name: 'Copy link' }).click();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(URL);
  // The button says so for a moment, then offers the copy again.
  await expect(cards(page).last().getByRole('button', { name: 'Copied' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('copied.png') });
  await expect(cards(page).last().getByRole('button', { name: 'Copy link' })).toBeVisible();
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      (globalThis as { opened?: string }).opened = url;
    };
  });
  // An empty spot of the card: the whole of it is the link.
  await cards(page)
    .last()
    .click({ position: { x: 20, y: 20 } });
  await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened)).toBe(URL);
  await page.screenshot({ path: test.info().outputPath('cards.png') });
  await app.close();
});

test('lists the artifacts of the project and keeps them after a restart', async () => {
  let [app, page] = await open();
  await showWindow(page);
  await expect(page.getByText('Artifacts the agent creates in this project')).toBeVisible();
  await createArtifact(page);
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await expect(list(page)).toContainText('Test report');
  await expect(
    list(page).getByRole('button', { name: 'Open the session: make a report' }),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('window.png') });
  await app.close();

  app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'artifact' } });
  const launcher = await app.firstWindow();
  page = await openFromLauncher(app, launcher, harness.folder('project'));
  await expect(list(page)).toContainText('Test report');

  // Another project has its own list.
  const other = await openTrusted(app, await reopenLauncher(app, page), harness.folder('other'));
  await showWindow(other);
  await expect(other.getByText('Artifacts the agent creates in this project')).toBeVisible();
  await app.close();
});

async function reopenLauncher(app: ElectronApplication, project: Page): Promise<Page> {
  const [launcher] = await Promise.all([
    app.waitForEvent('window'),
    project.evaluate(() => window.fidget.closeWindow()),
  ]);
  return launcher;
}

test('adds the link to the prompt and opens the file of the page', async () => {
  writeFileSync(path.join(harness.folder('project'), 'report.html'), '<h1>Report</h1>');
  const [app, page] = await open();
  await showWindow(page);
  await createArtifact(page);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Look at');
  await cards(page).getByRole('button', { name: 'Add to session' }).click();
  await expect(prompt).toHaveValue(`Look at ${URL} `);
  await expect(prompt).toBeFocused();
  await prompt.fill('');

  await list(page).getByRole('button', { name: 'Open the file: report.html' }).click();
  await expect(page.getByRole('tab', { name: 'report.html' })).toBeVisible();
  await expect(prompt).toBeHidden();
  // From a file, the link goes to the session the user last worked in.
  await list(page).getByRole('button', { name: 'Add to session' }).click();
  await expect(prompt).toHaveValue(`${URL} `);
  await expect(prompt).toBeFocused();
  await page.keyboard.type('explain');
  await expect(prompt).toHaveValue(`${URL} explain`);
  await page.screenshot({ path: test.info().outputPath('added.png') });
  await app.close();
});

test('deletes only the confirmed artifact and marks its card', async () => {
  const [app, page] = await open();
  await showWindow(page);
  await createArtifact(page);

  await list(page).getByRole('button', { name: 'Copy link: Test report' }).click();
  await expect(list(page).getByRole('button', { name: 'Copied' })).toBeVisible();

  await askDelete(page, list(page));
  const dialog = page.getByRole('dialog', { name: 'Delete the artifact?' });
  await expect(dialog).toContainText('Test report');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(list(page)).toContainText('Test report');

  // The card in the stream deletes too.
  await askDelete(page, cards(page));
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await expect(list(page)).toBeHidden();
  await expect(cards(page)).toContainText('Artifact deleted');
  await expect(cards(page).getByRole('button')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('deleted.png') });

  // The fake first asks to delete another artifact: that one must be refused.
  const deleted = claudeLog(harness).filter((entry) => entry['event'] === 'deleted');
  expect(deleted.map((entry) => entry['url'])).toEqual([URL]);
  await app.close();
});

test('says why a deletion failed and can take the row off the list', async () => {
  const [app, page] = await open({ FAKE_ARTIFACT_DELETE: 'fail' });
  await showWindow(page);
  await createArtifact(page);
  await askDelete(page, list(page));
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(list(page).getByRole('alert')).toContainText(
    'Not deleted: The artifact was not found.',
  );
  await expect(cards(page)).toContainText('Artifact created');

  await list(page).getByRole('button', { name: 'Remove from the list' }).click();
  await expect(list(page)).toBeHidden();
  await app.close();
});

test('a deletion asked by the agent takes a click, not a key', async () => {
  const [app, page] = await open();
  await showWindow(page);
  await createArtifact(page);
  await send(page, 'update it');
  await ask(page, 'Update').getByRole('button', { name: 'Update' }).click();
  await expect(stream(page).getByText('artifact step 2 done')).toBeVisible();

  await send(page, 'delete it');
  const request = ask(page, 'Delete');
  await expect(request).toContainText('Test report');
  await expect(request.getByRole('button', { name: /Always/ })).toHaveCount(0);
  await expect(request.getByRole('button').first()).toHaveText(/Deny/);
  await page.getByRole('textbox', { name: 'Message to agent' }).blur();
  await page.keyboard.press('y');
  await expect(request).toBeVisible();

  await request.getByRole('button', { name: 'Delete forever' }).click();
  await expect(cards(page).last()).toContainText('Artifact deleted');
  await expect(list(page)).toBeHidden();
  await app.close();
});

/** A session file as a terminal session in this project would leave it. */
function writeTerminalSession(project: string): string {
  const folder = harness.folder(project);
  const projects = harness.folder('claude-projects');
  const directory = path.join(projects, folder.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(directory, { recursive: true });
  const timestamp = '2026-11-26T10:00:00.000Z';
  const input = { file_path: path.join(folder, 'old.html') };
  const lines = [
    {
      type: 'user',
      cwd: folder,
      uuid: 'u1',
      timestamp,
      message: { role: 'user', content: 'Old question' },
    },
    {
      type: 'assistant',
      timestamp,
      message: { id: 'a1', content: [{ type: 'tool_use', id: 't1', name: 'Artifact', input }] },
    },
    {
      type: 'user',
      uuid: 'u2',
      timestamp,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
      },
      toolUseResult: { url: URL, title: 'Old report', seq: 1, path: input.file_path },
    },
  ];
  writeFileSync(
    path.join(directory, '11111111-2222-4333-8444-555555555555.jsonl'),
    lines.map((line) => JSON.stringify(line)).join('\n'),
  );
  return projects;
}

test('finds artifacts made in the terminal and opens their session', async () => {
  const projects = writeTerminalSession('project');
  const [app, page] = await open({ FIDGET_CLAUDE_PROJECTS: projects });
  await showWindow(page);
  await expect(list(page)).toContainText('Old report');
  await expect(list(page)).toContainText('Nov 26, 2026');
  await list(page).getByRole('button', { name: 'Open the session: Old question' }).click();
  await expect(page.getByRole('region', { name: 'Artifact: Old report' })).toBeVisible();
  await app.close();
});

test('shows artifacts of other projects and moves one here and back', async () => {
  const projects = writeTerminalSession('elsewhere');
  const env = { FIDGET_CLAUDE_PROJECTS: projects, FAKE_ARTIFACT_KNOWN: URL };
  let [app, page] = await open(env);
  await showWindow(page);
  await expect(page.getByText('Artifacts the agent creates in this project')).toBeVisible();
  const others = (window: Page) => window.getByRole('region', { name: 'Other artifacts' });
  const rows = others(page).getByRole('listitem');
  await others(page).getByRole('button', { name: 'Other artifacts' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Old report');
  await expect(rows).toContainText('elsewhere');
  // Nothing asks claude.ai until the user does.
  const asked = () => claudeLog(harness).filter((entry) => entry['event'] === 'listed').length;
  expect(asked()).toBe(0);

  await others(page).getByRole('button', { name: 'Refresh' }).click();
  await expect(others(page)).toContainText('Account list: just now');
  expect(asked()).toBe(1);
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('elsewhere');
  await expect(rows.nth(1)).toContainText('Account page 12');
  await expect(rows.nth(1)).toContainText('Docs');
  await page.screenshot({ path: test.info().outputPath('others.png') });
  await others(page).getByRole('button', { name: 'Show more (3)' }).click();
  await expect(rows).toHaveCount(13);
  await expect(others(page)).not.toContainText('Not mine');

  await rows
    .first()
    .getByRole('button', { name: /^More actions/ })
    .click();
  await page.getByRole('menuitem', { name: 'Add to project' }).click();
  await expect(list(page)).toContainText('Old report');
  await expect(rows).toHaveCount(12);
  await app.close();

  app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'artifact', ...env } });
  page = await openFromLauncher(app, await app.firstWindow(), harness.folder('project'));
  await expect(list(page)).toContainText('Old report');
  await others(page).getByRole('button', { name: 'Other artifacts' }).click();
  await expect(others(page)).toContainText('Account list:');
  await expect(others(page)).not.toContainText('Old report');
  await list(page)
    .getByRole('button', { name: /^More actions/ })
    .click();
  await page.getByRole('menuitem', { name: 'Remove from project' }).click();
  await expect(list(page)).toBeHidden();
  await expect(others(page)).toContainText('Old report');

  // One from the account can be deleted without adding it first.
  const row = others(page).getByRole('listitem').filter({ hasText: 'Account page 12' });
  await row.getByRole('button', { name: /^More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(row).toBeHidden();
  const deleted = claudeLog(harness).filter((entry) => entry['event'] === 'deleted');
  expect(deleted.map((entry) => entry['url'])).toEqual(['https://claude.ai/artifact/Account12']);
  await app.close();
});

test('says why the account list did not refresh', async () => {
  const [app, page] = await open({ FAKE_ARTIFACT_LIST: 'fail' });
  await showWindow(page);
  const others = page.getByRole('region', { name: 'Other artifacts' });
  await others.getByRole('button', { name: 'Other artifacts' }).click();
  await others.getByRole('button', { name: 'Refresh' }).click();
  await expect(others.getByRole('alert')).toContainText('Not signed in.');
  await expect(others.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await app.close();
});

test('shows a picture of the page, drawn apart from the app and the network', async () => {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    hits.push(request.url ?? '');
    response.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const outside = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const folder = harness.folder('project');
  writeFileSync(path.join(folder, '.secret.json'), '{}');
  writeFileSync(path.join(folder, 'report.css'), 'body { background: rgb(0, 160, 80); }');
  // Red means that something the page must not have was there.
  writeFileSync(
    path.join(folder, 'report.html'),
    `<!DOCTYPE html><title>Report</title><link rel="stylesheet" href="report.css">
    <img src="${outside}/image"><h1></h1><script>
      const bad = () => (document.body.style.background = 'rgb(255, 0, 0)');
      if (window.fidget || window.require || window.process) bad();
      fetch('${outside}/fetch').then(bad, () => {});
      fetch('.secret.json').then((r) => r.ok && bad(), () => {});
      window.open('${outside}/open');
      document.querySelector('h1').textContent = 'Drawn by a script';
      setTimeout(() => (location.href = '${outside}/go'), 100);
    </script>`,
  );

  const [app, page] = await open();
  await showWindow(page);
  await createArtifact(page);
  const picture = cards(page).getByRole('button', { name: 'Open the picture: Test report' });
  await expect(picture).toBeVisible();
  await expect(list(page).getByRole('button', { name: /^Open the picture/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('picture.png') });

  const colour = await cards(page)
    .locator('img')
    .evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context?.drawImage(
        image,
        image.naturalWidth - 20,
        image.naturalHeight - 20,
        1,
        1,
        0,
        0,
        1,
        1,
      );
      return [...(context?.getImageData(0, 0, 1, 1).data ?? [])];
    });
  expect(colour[0]).toBeLessThan(40);
  expect(colour[1]).toBeGreaterThan(120);
  expect(hits).toEqual([]);
  // The window that drew the page is gone.
  expect(app.windows()).toHaveLength(1);

  await picture.click();
  const viewer = page.getByRole('dialog', { name: 'Test report' });
  await expect(viewer.locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();

  // The picture goes together with the artifact.
  const saved = () => readdirSync(path.join(harness.userData, 'artifact-snapshots'));
  expect(saved()).toHaveLength(1);
  await askDelete(page, list(page));
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(cards(page)).toContainText('Artifact deleted');
  await expect(picture).toBeHidden();
  await expect.poll(saved).toHaveLength(0);
  await app.close();
  server.close();
});
