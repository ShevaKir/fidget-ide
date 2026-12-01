import { app } from 'electron';
import { findAllExecutables } from './find-executable';

/** End-to-end tests point the lookup at a folder of fake tools. Ignored in packaged builds. */
function lookupPath(): string | undefined {
  const override = process.env['FIDGET_ENV_PATH'];
  return !app.isPackaged && override !== undefined ? override : process.env['PATH'];
}

/** Every install of `name` on PATH, in PATH order. */
export function findAll(name: string): string[] {
  return findAllExecutables(name, {
    pathValue: lookupPath(),
    platform: process.platform,
    pathExt: process.env['PATHEXT'],
  });
}
