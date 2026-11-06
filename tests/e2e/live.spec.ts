import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted } from './support/app';

// Uses the real CLI and your subscription: run with `npm run test:e2e:live`.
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
  harness.cleanup();
});
