import { expect, test, type Page } from '@playwright/test';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness, launch, openTrusted, trackPageErrors, type Harness } from './support/app';

const fakeOpenscad = fileURLToPath(new URL('./support/fake-openscad.mjs', import.meta.url));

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

async function openFiles(page: Page) {
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await tree(page).waitFor();
}

/** A one-page PDF with a line of text, offsets computed so the xref table is valid. */
function onePagePdf(text: string): string {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

/** A 20 × 10 × 5 box as ASCII STL: 12 triangles. */
function boxStl(): string {
  const p = (x: number, y: number, z: number) => `vertex ${x * 20} ${y * 10} ${z * 5}`;
  const quads = [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ],
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
    [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  ] as const;
  const lines = ['solid box'];
  for (const [a, b, c, d] of quads) {
    for (const triangle of [
      [a, b, c],
      [a, c, d],
    ]) {
      lines.push('facet normal 0 0 0', 'outer loop');
      for (const [x, y, z] of triangle) lines.push(p(x, y, z));
      lines.push('endloop', 'endfacet');
    }
  }
  lines.push('endsolid box');
  return lines.join('\n');
}

test('shows a PDF page by page and zooms it', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'manual.pdf'), onePagePdf('Hello from the PDF'));
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const errors = trackPageErrors(page);
  await openFiles(page);

  await row(page, 'manual.pdf').click();
  await expect(page.getByText('1 page')).toBeVisible();
  const sheet = page.getByRole('img', { name: 'Page 1' });
  await expect(sheet).toBeVisible();
  const before = (await sheet.boundingBox())?.width ?? 0;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await sheet.boundingBox())?.width ?? 0).toBeGreaterThan(before);
  // The page is drawn: some pixels are dark text on white paper. A zoom redraws it.
  const darkPixels = () =>
    sheet.evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('2d');
      if (!context) return 0;
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let index = 0; index < data.length; index += 4) if ((data[index] ?? 255) < 100) count++;
      return count;
    });
  await expect.poll(darkPixels).toBeGreaterThan(50);
  expect(errors).toEqual([]);
  await app.close();
});

test('shows an STL model with its size and triangle count', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'box.stl'), boxStl());
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const errors = trackPageErrors(page);
  await openFiles(page);

  await row(page, 'box.stl').click();
  await expect(page.getByText('Size: 20 × 10 × 5 mm')).toBeVisible();
  await expect(page.getByText('12 triangles')).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Wireframe' }).click();
  await expect(page.getByRole('button', { name: 'Wireframe' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Reset camera' }).click();
  expect(errors).toEqual([]);
  await app.close();
});

test('shows a spinner while a model loads', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'box.stl'), boxStl());
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  // The file read waits until the test lets it go, so the loading state stays on screen.
  await app.evaluate(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('files:read-binary');
    if (!original) throw new Error('No binary read handler');
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (globalThis as { releaseRead?: () => void }).releaseRead = release;
    ipcMain.removeHandler('files:read-binary');
    ipcMain.handle('files:read-binary', async (...args) => {
      await gate;
      return original(...args);
    });
  });

  await row(page, 'box.stl').click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
  await app.evaluate(() => (globalThis as { releaseRead?: () => void }).releaseRead?.());
  await expect(page.getByText('Size: 20 × 10 × 5 mm')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeHidden();
  await app.close();
});

test('shows OBJ, 3MF, glTF and PLY standing up, like STL', async () => {
  const folder = harness.folder('a');
  const samples = fileURLToPath(new URL('../../samples/preview/models/', import.meta.url));
  const formats = ['stl', 'obj', '3mf', 'glb', 'ply'];
  for (const format of formats) {
    copyFileSync(path.join(samples, `pyramid.${format}`), path.join(folder, `pyramid.${format}`));
  }
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const errors = trackPageErrors(page);
  await openFiles(page);

  // The same stepped pyramid in every format: Y-up formats are turned to stand on Z.
  for (const format of formats) {
    await row(page, `pyramid.${format}`).click();
    await expect(page.getByText('Size: 40 × 40 × 30 mm')).toBeVisible();
    await expect(page.getByText('36 triangles')).toBeVisible();
  }
  expect(errors).toEqual([]);
  await app.close();
});

test('renders SCAD with OpenSCAD and again when the file changes', async () => {
  const folder = harness.folder('a');
  const file = path.join(folder, 'model.scad');
  writeFileSync(file, 'cube(10);\n');
  const app = await launch(harness, { env: { FIDGET_OPENSCAD_PATH: fakeOpenscad } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'model.scad').click();
  await expect(page.getByText('Size: 10 × 10 × 10 mm')).toBeVisible();
  await expect(page.getByText(/^OpenSCAD: [\d.]+ s$/)).toBeVisible();

  // The agent changes the model: it renders again by itself.
  writeFileSync(file, 'cube(30);\n');
  await expect(page.getByText('Size: 30 × 30 × 30 mm')).toBeVisible();

  await page.getByRole('radio', { name: 'Before / after' }).click();
  await expect(page.getByText('Size: 10 × 10 × 10 mm')).toBeVisible();
  await expect(page.getByText('Size: 30 × 30 × 30 mm')).toBeVisible();

  await page.getByRole('radio', { name: '3D + source' }).click();
  await expect(page.getByText('cube(30);')).toBeVisible();

  // A broken file keeps the last good model and says why.
  writeFileSync(file, 'error here\n');
  await expect(page.getByRole('alert')).toContainText('syntax error');
  await expect(page.getByText('Size: 30 × 30 × 30 mm')).toBeVisible();
  await app.close();
});

test('explains what to do without OpenSCAD', async () => {
  const folder = harness.folder('a');
  writeFileSync(path.join(folder, 'model.scad'), 'cube(10);\n');
  const app = await launch(harness, { env: { FIDGET_OPENSCAD_PATH: '' } });
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await openFiles(page);

  await row(page, 'model.scad').click();
  await expect(page.getByText('OpenSCAD is not installed', { exact: false })).toBeVisible();
  await expect(page.getByText('cube(10);')).toBeVisible();
  await app.close();
});
