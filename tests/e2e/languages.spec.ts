import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

function write(folder: string, file: string, bytes: number) {
  mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
  writeFileSync(path.join(folder, file), 'x'.repeat(bytes));
}

test('the status bar shows the languages and a table of all of them', async () => {
  const folder = harness.folder('project');
  write(folder, 'src/app.ts', 600);
  write(folder, 'src/style.css', 300);
  write(folder, 'run.sh', 100);
  write(folder, 'node_modules/dep/index.js', 50_000);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  const bar = page.getByRole('contentinfo').getByRole('button', { name: /^Languages:/ });
  await expect(bar).toHaveText('TypeScript 60% · CSS 30% · Shell 10%');

  await bar.click();
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('row').nth(1)).toHaveText(/TypeScript\s*60%\s*1/);
  await page.keyboard.press('Escape');
  await expect(table).toBeHidden();

  // A new file in the project folder counts after the edits settle.
  write(folder, 'more.ts', 1000);
  await expect(bar).toHaveText('TypeScript 80% · CSS 15% · Shell 5%', { timeout: 10_000 });
  await app.close();
});
