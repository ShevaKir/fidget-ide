import { existsSync } from 'node:fs';
import { open, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ScratchRecords } from './scratch-records';

/** Where the CLI keeps its data: `CLAUDE_CONFIG_DIR` or `~/.claude`, and its `projects`. */
export interface ClaudeDataPaths {
  configDir: string;
  projectsRoot: string;
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The first lines of a transcript carry `cwd`; a whole long file is not read. */
const HEAD_BYTES = 64 * 1024;

async function readHead(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function recordedCwds(folder: string): Promise<string[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.jsonl'));
  const cwds: string[] = [];
  for (const name of files) {
    const head = await readHead(path.join(folder, name));
    const match = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(head);
    if (match?.[1] !== undefined) cwds.push(JSON.parse(`"${match[1]}"`) as string);
  }
  return cwds;
}

/**
 * The CLI's folder for `cwd`, only when its transcripts name that very folder: another
 * path may encode to the same name, and its history must not be deleted. The CLI's
 * other projects are not scanned: quick-session paths are short and encode plainly.
 */
export async function claudeProjectFolder(
  cwd: string,
  projectsRoot: string,
): Promise<string | null> {
  const folder = path.join(projectsRoot, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  if (!existsSync(folder)) return null;
  const cwds = await recordedCwds(folder);
  return cwds.every((recorded) => recorded === cwd) ? folder : null;
}

/** The newest transcript write in the folder's history, or 0 without one. */
export async function lastTranscriptWrite(cwd: string, paths: ClaudeDataPaths): Promise<number> {
  const folder = await claudeProjectFolder(cwd, paths.projectsRoot);
  if (!folder) return 0;
  let newest = 0;
  for (const name of await readdir(folder)) {
    if (!name.endsWith('.jsonl')) continue;
    newest = Math.max(newest, (await stat(path.join(folder, name))).mtimeMs);
  }
  return newest;
}

/**
 * Deletes what the CLI stored about the folder: its project folder with transcripts and
 * memory, and the per-session file history and environment. `~/.claude.json` and the
 * shared `history.jsonl` are the user's files and stay (D-167).
 */
export async function removeClaudeData(cwd: string, paths: ClaudeDataPaths): Promise<void> {
  const folder = await claudeProjectFolder(cwd, paths.projectsRoot);
  if (!folder) return;
  const sessions = (await readdir(folder))
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => name.slice(0, -'.jsonl'.length))
    .filter((id) => SESSION_ID.test(id));
  for (const id of sessions) {
    await rm(path.join(paths.configDir, 'file-history', id), { recursive: true, force: true });
    await rm(path.join(paths.configDir, 'session-env', id), { recursive: true, force: true });
  }
  await rm(folder, { recursive: true, force: true });
}

/** Folders whose last use is older than `ttl` and whose window is closed. */
export async function expiredScratch(
  records: ScratchRecords,
  options: {
    now: number;
    ttl: number;
    isOpen: (folder: string) => boolean;
    lastWrite: (folder: string) => Promise<number>;
  },
): Promise<string[]> {
  const expired: string[] = [];
  for (const [folder, { lastActiveAt }] of Object.entries(records)) {
    if (options.isOpen(folder)) continue;
    const last = Math.max(lastActiveAt, await options.lastWrite(folder));
    if (options.now - last >= options.ttl) expired.push(folder);
  }
  return expired;
}
