import { app } from 'electron';
import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ScadRender } from '../../shared/files';
import { findExecutable } from '../env/find-executable';

const RENDER_TIMEOUT_MS = 180_000;
/** The end of OpenSCAD's log says what went wrong; the start is version noise. */
const ERROR_LINES = 12;

/** Where the installers put it when it is not on PATH. */
const KNOWN_PLACES: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ['/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD'],
  win32: ['C:\\Program Files\\OpenSCAD\\openscad.exe'],
};

/** Lets end-to-end tests swap in a fake OpenSCAD, or none. Ignored in packaged builds. */
function testOverride(): string | null | undefined {
  const override = process.env['FIDGET_OPENSCAD_PATH'];
  if (app.isPackaged || override === undefined) return undefined;
  return override && existsSync(override) ? override : null;
}

export function findOpenscad(): string | null {
  const override = testOverride();
  if (override !== undefined) return override;
  const onPath = findExecutable('openscad', {
    pathValue: process.env['PATH'],
    platform: process.platform,
    pathExt: process.env['PATHEXT'],
  });
  return onPath ?? KNOWN_PLACES[process.platform]?.find((place) => existsSync(place)) ?? null;
}

/** One render per file: a newer request cancels the one still running. */
const running = new Map<string, AbortController>();

/** Renders a `.scad` file to STL in a temporary folder and returns its bytes. */
export async function renderScad(file: string): Promise<ScadRender> {
  const openscad = findOpenscad();
  if (!openscad) return { kind: 'missing' };

  running.get(file)?.abort();
  const controller = new AbortController();
  running.set(file, controller);
  const folder = await mkdtemp(path.join(tmpdir(), 'fidget-scad-'));
  const output = path.join(folder, 'model.stl');
  const started = Date.now();
  try {
    await execa(openscad, ['-o', output, file], {
      cwd: path.dirname(file),
      timeout: RENDER_TIMEOUT_MS,
      cancelSignal: controller.signal,
    });
    const data = await readFile(output);
    return { kind: 'stl', data: new Uint8Array(data), ms: Date.now() - started };
  } catch (error) {
    if (controller.signal.aborted) return { kind: 'cancelled' };
    const log = String((error as { stderr?: unknown }).stderr ?? (error as Error).message);
    return { kind: 'error', message: log.trim().split('\n').slice(-ERROR_LINES).join('\n') };
  } finally {
    if (running.get(file) === controller) running.delete(file);
    await rm(folder, { recursive: true, force: true });
  }
}
