import { app, shell } from 'electron';
import log from 'electron-log/main';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, realpath, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { ScratchProject } from '../../shared/ipc';
import { listSessions } from '../agent/claude/history';
import { settings } from '../settings';
import { isProjectOpen, openProject } from '../windows';
import { touchRecent } from './recents';
import {
  claudeProjectFolder,
  expiredScratch,
  lastTranscriptWrite,
  removeClaudeData,
  type ClaudeDataPaths,
} from './scratch-cleanup';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Quick-session folders (D-167) live with the app's own data, one folder per session. */
function scratchRoot(): string {
  return path.join(app.getPath('userData'), 'scratch');
}

/** Tests shorten the day so a folder expires right away. */
function lifetime(): number {
  const override = app.isPackaged ? undefined : process.env['FIDGET_SCRATCH_TTL_MS'];
  return override === undefined ? DAY_MS : Number(override);
}

function claudeDataPaths(): ClaudeDataPaths {
  const configDir = process.env['CLAUDE_CONFIG_DIR'] || path.join(homedir(), '.claude');
  const override = app.isPackaged ? undefined : process.env['FIDGET_CLAUDE_PROJECTS'];
  return { configDir, projectsRoot: override ?? path.join(configDir, 'projects') };
}

/** `2026-12-18-1432-a3f9`: sorts by time, and two in the same minute still differ. */
function folderName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${date}-${time}-${randomBytes(2).toString('hex')}`;
}

function isInsideRoot(folder: string): boolean {
  const relative = path.relative(scratchRoot(), folder);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function forgetScratch(folder: string): void {
  const records = Object.entries(settings.getScratch()).filter(([key]) => key !== folder);
  settings.setScratch(Object.fromEntries(records));
}

export function isScratch(folder: string): boolean {
  return folder in settings.getScratch();
}

export async function newScratch(): Promise<void> {
  const created = path.join(scratchRoot(), folderName(new Date()));
  await mkdir(created, { recursive: true });
  // `openProject` keys windows by the real path, so the list uses it too.
  const folder = await realpath(created);
  settings.setScratch({ ...settings.getScratch(), [folder]: { lastActiveAt: Date.now() } });
  // An empty folder the app made itself has no hooks or settings to distrust.
  settings.trustProject(folder);
  await openProject(folder);
}

/**
 * Deletes a listed folder whose window is closed: the CLI's data for good, the folder to
 * the trash. The record goes last, so a failed attempt is tried again on the next check.
 */
export async function deleteScratch(folder: string): Promise<void> {
  if (!isScratch(folder) || !isInsideRoot(folder)) throw new Error('Not a quick-session folder');
  if (isProjectOpen(folder)) throw new Error('Close the window before deleting its folder');
  await removeClaudeData(folder, claudeDataPaths());
  if (existsSync(folder)) {
    try {
      await shell.trashItem(folder);
    } catch (error) {
      // Some Linux desktops have no trash.
      log.warn('Quick session: no trash, deleting the folder', error);
      await rm(folder, { recursive: true, force: true });
    }
  }
  forgetScratch(folder);
  settings.forgetProject(folder);
}

/** Keeps the folder where it is, off the deletion list and in the recent folders. */
export function keepScratch(folder: string): void {
  if (!isScratch(folder)) return;
  forgetScratch(folder);
  settings.setRecents(touchRecent(settings.getRecents(), folder, Date.now()));
}

export async function listScratch(): Promise<ScratchProject[]> {
  const paths = claudeDataPaths();
  const entries = Object.entries(settings.getScratch()).filter(([folder]) => existsSync(folder));
  const projects = await Promise.all(
    entries.map(async ([folder, { lastActiveAt }]): Promise<ScratchProject> => {
      const history = await claudeProjectFolder(folder, paths.projectsRoot);
      const title = history ? (listSessions(history)[0]?.title ?? null) : null;
      const open = isProjectOpen(folder);
      const lastUsed = Math.max(lastActiveAt, await lastTranscriptWrite(folder, paths));
      return {
        path: folder,
        title,
        lastUsedAt: lastUsed,
        deletesAt: open ? null : lastUsed + lifetime(),
        open,
      };
    }),
  );
  return projects.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

async function sweep(): Promise<void> {
  const paths = claudeDataPaths();
  const expired = await expiredScratch(settings.getScratch(), {
    now: Date.now(),
    ttl: lifetime(),
    isOpen: isProjectOpen,
    lastWrite: (folder) => lastTranscriptWrite(folder, paths),
  });
  for (const folder of expired) {
    try {
      await deleteScratch(folder);
    } catch (error) {
      log.warn('Quick session: could not delete', folder, error);
    }
  }
}

/** On start and then every hour while the app runs; nothing runs while it is closed. */
export function startScratchSweep(): void {
  const run = () => void sweep().catch((error: unknown) => log.warn('Quick session sweep', error));
  run();
  setInterval(run, HOUR_MS).unref();
}
