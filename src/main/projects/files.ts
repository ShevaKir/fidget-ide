import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

const MAX_FILES = 20_000;
const IGNORED = new Set([
  '.git',
  '.venv',
  '__pycache__',
  'bin',
  'build',
  'dist',
  'node_modules',
  'obj',
  'out',
  'target',
]);

async function walk(root: string, folder: string, found: string[]): Promise<void> {
  const entries = await readdir(path.join(root, folder), { withFileTypes: true });
  for (const entry of entries) {
    if (found.length >= MAX_FILES) return;
    const relative = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED.has(entry.name)) await walk(root, relative, found);
    } else if (entry.isFile()) {
      found.push(relative);
    }
  }
}

/** Lists files for @ mentions: git's view when possible, so .gitignore applies. */
export async function listProjectFiles(cwd: string): Promise<string[]> {
  try {
    const args = ['ls-files', '--cached', '--others', '--exclude-standard'];
    const { stdout } = await execa('git', args, { cwd });
    return stdout.split('\n').filter(Boolean).slice(0, MAX_FILES);
  } catch {
    const found: string[] = [];
    await walk(cwd, '', found);
    return found;
  }
}

/**
 * The project's own CLAUDE.md, at the root or in `.claude/` where Claude Code also reads it.
 * Without one an empty session offers to have the agent write it (spec 4.15).
 */
export function hasProjectInstructions(cwd: string): boolean {
  return [path.join(cwd, 'CLAUDE.md'), path.join(cwd, '.claude', 'CLAUDE.md')].some((file) =>
    existsSync(file),
  );
}
