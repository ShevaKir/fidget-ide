import { execFile } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { ExternalSession } from '../../../shared/ipc';

/**
 * `~/.claude/sessions/<pid>.json` describes a running CLI process. The format is internal
 * (research/claude-cli.md), so only the fields used here are checked. Next to each file there
 * is a `.key` file: it is never read.
 */
const liveSessionSchema = z.object({
  pid: z.number().int().positive(),
  sessionId: z.string(),
  cwd: z.string(),
  status: z.string().optional(),
  /** Start time as `ps -o lstart` prints it in UTC, to tell a reused pid apart. */
  procStart: z.string().optional(),
});

type LiveSession = z.infer<typeof liveSessionSchema>;

export function sessionsFolder(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env['CLAUDE_CONFIG_DIR'] || path.join(homedir(), '.claude'), 'sessions');
}

function isRunning(pid: number): boolean {
  try {
    // Signal 0 only checks that the process exists, on every platform.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const run = promisify(execFile);
const startChecks = new Map<string, Promise<boolean>>();

function sameStart(a: string, b: string): boolean {
  return a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
}

/**
 * A crashed CLI leaves its file behind, and the pid may later go to another program.
 * macOS and Linux can tell them apart by start time; on Windows a live pid is trusted.
 */
async function startedAt(pid: number, expected: string): Promise<boolean> {
  try {
    const { stdout } = await run('ps', ['-o', 'lstart=', '-p', String(pid)], {
      env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
    });
    return sameStart(stdout, expected);
  } catch {
    return false;
  }
}

function isSameProcess(session: LiveSession): Promise<boolean> {
  if (!session.procStart || process.platform === 'win32') return Promise.resolve(true);
  const key = `${session.pid}:${session.procStart}`;
  let check = startChecks.get(key);
  if (!check) {
    check = startedAt(session.pid, session.procStart);
    startChecks.set(key, check);
  }
  return check;
}

async function readSession(file: string): Promise<LiveSession | null> {
  try {
    const parsed = liveSessionSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    // Missing, half written or not JSON: the same as no file.
    return null;
  }
}

async function samePlace(cwd: string, folder: string, real: string): Promise<boolean> {
  if (cwd === folder || cwd === real) return true;
  try {
    return (await realpath(cwd)) === real;
  } catch {
    return false;
  }
}

/** CLI processes running in `folder`, whoever started them. Any failure means none. */
export async function listLiveSessions(
  folder: string,
  root: string = sessionsFolder(),
): Promise<ExternalSession[]> {
  let names: string[];
  try {
    names = (await readdir(root)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  const real = await realpath(folder).catch(() => folder);

  const sessions = await Promise.all(
    names.map(async (name) => {
      const session = await readSession(path.join(root, name));
      if (!session || !(await samePlace(session.cwd, folder, real))) return null;
      if (!isRunning(session.pid) || !(await isSameProcess(session))) return null;
      return { sessionId: session.sessionId, busy: session.status === 'busy' };
    }),
  );
  return sessions.filter((session) => session !== null);
}
