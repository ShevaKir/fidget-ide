import { execa } from 'execa';
import type { ClaudeInstall } from '../../shared/ipc';
import { findExecutable } from '../env/find-executable';

const VERSION_TIMEOUT_MS = 5000;

/** Extracts `2.1.318` from `2.1.318 (Claude Code)`. */
export function parseClaudeVersion(output: string): string | null {
  return /\d+\.\d+\.\d+\S*/.exec(output)?.[0] ?? null;
}

export async function detectClaude(): Promise<ClaudeInstall | null> {
  const path = findExecutable('claude', {
    pathValue: process.env['PATH'],
    platform: process.platform,
    pathExt: process.env['PATHEXT'],
  });
  if (!path) return null;

  try {
    const { stdout } = await execa(path, ['--version'], { timeout: VERSION_TIMEOUT_MS });
    return { path, version: parseClaudeVersion(stdout) };
  } catch {
    return { path, version: null };
  }
}
