import path from 'node:path';

/** `/Users/me/.claude/x` reads as `~/.claude/x`; paths outside home stay as they are. */
export function shortenHome(file: string, home: string, paths = path): string {
  const relative = paths.relative(home, file);
  if (!relative || relative.startsWith('..') || paths.isAbsolute(relative)) return file;
  return `~${paths.sep}${relative}`;
}
