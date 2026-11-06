import { app } from 'electron';
import { execa } from 'execa';
import { existsSync } from 'node:fs';
import type { ClaudeInstall } from '../../shared/ipc';
import { findExecutable } from '../env/find-executable';

const VERSION_TIMEOUT_MS = 5000;

/** Extracts `2.1.318` from `2.1.318 (Claude Code)`. */
export function parseClaudeVersion(output: string): string | null {
  return /\d+\.\d+\.\d+\S*/.exec(output)?.[0] ?? null;
}

/** Lets end-to-end tests swap in a fake CLI. Ignored in packaged builds. */
function testOverride(): string | null | undefined {
  const override = process.env['FIDGET_CLAUDE_PATH'];
  if (app.isPackaged || !override) return undefined;
  return existsSync(override) ? override : null;
}

function findClaude(): string | null {
  const override = testOverride();
  if (override !== undefined) return override;
  return findExecutable('claude', {
    pathValue: process.env['PATH'],
    platform: process.platform,
    pathExt: process.env['PATHEXT'],
  });
}

export async function detectClaude(): Promise<ClaudeInstall | null> {
  const path = findClaude();
  if (!path) return null;

  try {
    const { stdout } = await execa(path, ['--version'], { timeout: VERSION_TIMEOUT_MS });
    return { path, version: parseClaudeVersion(stdout) };
  } catch {
    return { path, version: null };
  }
}
