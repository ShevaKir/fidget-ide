import { expect, test, type Page } from '@playwright/test';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness, launch, openTrusted, trackPageErrors, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

const tree = (page: Page) => page.getByRole('tree', { name: 'Files' });
const row = (page: Page, name: string) =>
  tree(page).getByRole('button', {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`),
  });
const document = (page: Page) => page.locator('article');

async function openFiles(page: Page) {
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await tree(page).waitFor();
}

const picture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>';

test('shows a picture with its size and zooms it', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'logo.svg'), picture);
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'logo.svg').click();
  await expect(page.getByRole('img', { name: 'logo.svg' })).toBeVisible();
  await expect(page.getByText('40 × 20 px', { exact: false })).toBeVisible();
  const actual = page.getByRole('button', { name: 'Actual size' });
  await expect(actual).toHaveText('100%');

  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(actual).toHaveText('125%');
  const box = await page.getByRole('img', { name: 'logo.svg' }).boundingBox();
  expect(box?.width).toBe(50);

  // An SVG is text too.
  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.getByText('<rect', { exact: false })).toBeVisible();
  // Colored as XML: the tag name and the attribute are separate spans.
  await expect(page.locator('pre code span', { hasText: 'rect' }).first()).toBeVisible();
  await app.close();
});

test('colors files known by name, such as .env', async () => {
  const folder = harness.folder('a');
  writeFileSync(
    path.join(folder, '.env'),
    '# Local settings\nAPI_URL="https://example.com"\nDEBUG=true\n',
  );
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, '.env').click();
  await expect(page.getByText('# Local settings')).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('pre code span')
        .evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size),
    )
    .toBeGreaterThan(1);
  await app.close();
});

test('renders Markdown with pictures, links and diagrams', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'logo.svg'), picture);
  writeFileSync(path.join(folder, 'other.md'), '# Other page\n');
  writeFileSync(
    path.join(folder, 'README.md'),
    [
      '# Project title',
      '',
      'See [the other page](other.md) and <b>raw html</b>.',
      '',
      '![Logo](logo.svg)',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
    ].join('\n'),
  );
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const errors = trackPageErrors(page);
  await openFiles(page);

  await row(page, 'README.md').click();
  await expect(document(page).getByRole('heading', { name: 'Project title' })).toBeVisible();
  // Raw HTML stays text (D-045).
  await expect(document(page)).toContainText('<b>raw html</b>');
  await expect(document(page).getByRole('img', { name: 'Logo' })).toHaveAttribute(
    'src',
    /^data:image\/svg\+xml;base64,/,
  );
  const diagram = document(page).locator('img[src^="data:image/svg+xml;charset=utf-8"]');
  await expect(diagram).toBeVisible({ timeout: 15_000 });

  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.getByText('# Project title')).toBeVisible();
  await page.getByRole('radio', { name: 'Preview' }).click();

  await document(page).getByRole('link', { name: 'the other page' }).click();
  await expect(document(page).getByRole('heading', { name: 'Other page' })).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('the open preview follows the agent and shows the session', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'README.md'), '# Before\n');
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'edit-file' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);
  await row(page, 'README.md').dblclick();
  await expect(document(page).getByRole('heading', { name: 'Before' })).toBeVisible();

  await page.getByRole('tab', { name: /New session/ }).click();
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('edit README.md');
  await prompt.press('Enter');
  await page.getByRole('tab', { name: 'README.md', exact: true }).click();

  await expect(document(page)).toContainText('edited by agent');
  await app.close();
});

test('shows CSV as a table and minified JSON formatted', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'people.csv'), 'name,city\n"Smith, J",Kyiv\nLee,Lviv\n');
  writeFileSync(path.join(folder, 'data.json'), '{"a":1,"b":[true]}');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'people.csv').click();
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'city' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Smith, J' })).toBeVisible();

  await row(page, 'data.json').click();
  await expect(page.getByText('"b": [', { exact: false })).toBeVisible();
  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.getByText('{"a":1,"b":[true]}')).toBeVisible();
  await app.close();
});

test('previews Word, Excel and PowerPoint files', async () => {
  const folder = harness.folder('a');
  const samples = fileURLToPath(new URL('../../samples/preview/office/', import.meta.url));
  for (const file of ['report.docx', 'budget.xlsx', 'deck.pptx']) {
    copyFileSync(path.join(samples, file), path.join(folder, file));
  }
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const errors = trackPageErrors(page);
  await openFiles(page);

  await row(page, 'report.docx').click();
  // Word pages draw in their own frame (D-112).
  const word = page.frameLocator('iframe[title="report.docx"]');
  await expect(word.getByText('Fidget IDE sample document')).toBeVisible();
  await expect(word.getByRole('cell', { name: 'docx-preview' })).toBeVisible();
  await expect(word.locator('img')).toHaveAttribute('src', /^data:image\/png/);
  // List bullets from the Symbol font become plain dots.
  const styles = await word.locator('style').allTextContents();
  expect(styles.join('')).not.toContain('\uf0b7');

  await row(page, 'budget.xlsx').click();
  await expect(page.getByRole('cell', { name: '895' })).toBeVisible();
  await page.getByRole('radio', { name: 'People' }).click();
  await expect(page.getByRole('cell', { name: 'Smith, J' })).toBeVisible();

  await row(page, 'deck.pptx').click();
  await expect(page.getByText('3 slides')).toBeVisible();
  const slide = page.getByRole('img', { name: 'Slide 1' });
  // The slide is drawn: its canvas has dark title text on white.
  await expect
    .poll(() =>
      slide.evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext('2d');
        if (!context || canvas.width === 0) return 0;
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let index = 0; index < data.length; index += 4)
          if ((data[index] ?? 255) < 100) count++;
        return count;
      }),
    )
    .toBeGreaterThan(100);
  expect(errors).toEqual([]);
  await app.close();
});
