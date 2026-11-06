import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

interface FindOptions {
  pathValue: string | undefined;
  platform: NodeJS.Platform;
  pathExt?: string | undefined;
}

function isExecutableFile(candidate: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(candidate).isFile()) return false;
    if (platform !== 'win32') accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Returns the first match for `name` on PATH, or null. */
export function findExecutable(name: string, options: FindOptions): string | null {
  const { pathValue, platform, pathExt } = options;
  if (!pathValue) return null;

  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const extensions =
    platform === 'win32' ? ['', ...(pathExt ?? '.EXE;.CMD;.BAT').split(';')] : [''];

  for (const directory of pathValue.split(pathApi.delimiter)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const candidate = pathApi.join(directory, name + extension);
      if (isExecutableFile(candidate, platform)) return candidate;
    }
  }
  return null;
}
