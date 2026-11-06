import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createHarness, launch, openTrusted } from './support/app';

// Uses the real CLI and your subscription: run with `npm run test:e2e:live`.
/** The real CLI records these throwaway folders in the user's history. */
function forgetLiveProject(folder: string) {
  const encoded = folder.replace(/[^a-zA-Z0-9]/g, '-');
  rmSync(path.join(homedir(), '.claude/projects', encoded), { recursive: true, force: true });
}

test.skip(!process.env['FIDGET_LIVE'], 'Set FIDGET_LIVE=1 to run against the real claude');
test.setTimeout(120_000);

test('talks to the real claude', async () => {
  const harness = createHarness();
  const folder = harness.folder('live');
  writeFileSync(path.join(folder, 'README.md'), 'The secret word is mango.\n');

  const app = await launch(harness, { claudePath: '' });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('What is the secret word in README.md? Reply with just that word.');
  await prompt.press('Enter');

  await expect(page.getByRole('log').getByText('mango', { exact: false }).last()).toBeVisible({
    timeout: 90_000,
  });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('fills the Inspector from the real session', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-inspector');
  const app = await launch(harness, { claudePath: '' });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const context = page.getByRole('region', { name: 'Context', exact: true });
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Reply with just: ready');
  await prompt.press('Enter');

  await expect(page.getByRole('log').getByText('ready', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(context).toContainText(/\d+%/, { timeout: 15_000 });
  await expect(context).toContainText('$');
  await context.getByRole('button', { name: "What's in context" }).click();
  await expect(context.getByRole('listitem')).toHaveCount(4);

  await context.getByRole('button', { name: 'Compact' }).click();
  await expect(page.getByRole('log').getByText('Context compacted')).toBeVisible({
    timeout: 60_000,
  });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('asks before changing files, saves a rule and respects a denial', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-permissions');
  const app = await launch(harness, { claudePath: '' });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });

  await prompt.fill('Run this exact Bash command and nothing else: mkdir dir-one');
  await prompt.press('Enter');
  await page.getByRole('button', { name: /Always allow/ }).click({ timeout: 60_000 });
  await expect.poll(() => existsSync(path.join(folder, 'dir-one')), { timeout: 60_000 }).toBe(true);

  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  const rules = readFileSync(path.join(folder, '.claude/settings.local.json'), 'utf8');
  expect(rules).toContain('mkdir dir-one');

  await prompt.fill('Run this exact Bash command and nothing else: rm -rf dir-one');
  await prompt.press('Enter');
  await page.getByRole('button', { name: /^Deny\s*N$/ }).click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  expect(existsSync(path.join(folder, 'dir-one'))).toBe(true);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('reopens a past session from the real history', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-history');

  let app = await launch(harness, { claudePath: '' });
  let page = await openTrusted(app, await app.firstWindow(), folder);
  let prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Remember the word kiwi. Reply with just: saved');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('saved', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await app.close();

  app = await launch(harness, { claudePath: '' });
  const launcher = await app.firstWindow();
  [page] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: /^live-history/ }).click(),
  ]);
  await page.getByRole('button', { name: /Remember the word kiwi/ }).click({ timeout: 15_000 });
  await expect(page.getByRole('log').getByText('saved', { exact: true })).toBeVisible();

  prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Which word did I ask you to remember? Reply with just that word.');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText(/^kiwi/i).last()).toBeVisible({ timeout: 60_000 });

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});
