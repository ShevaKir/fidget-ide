import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import log from 'electron-log/main';
import type { AgentEvent } from '../../shared/agent/events';
import { IpcChannel, type ArtifactsState } from '../../shared/ipc';
import { findArtifactEvents } from '../agent/claude/artifact-history';
import { findProjectFolder } from '../agent/claude/history';
import { claudeProvider } from '../agent/claude/provider';
import { historyRoot } from '../agent/sessions';
import { resolveInside, toRelative } from '../projects/tree';
import { settings } from '../settings';
import { allWindows, projectPathFor } from '../windows';
import { applyArtifactEvent, dropArtifact, isShown, type ArtifactBook } from './records';
import { dropSnapshot, readSnapshot, takeSnapshot } from './snapshot';

function readBook(cwd: string): ArtifactBook {
  return { artifacts: settings.getArtifacts(cwd), deleted: settings.getDeletedArtifacts() };
}

/** Saves what changed; a link deleted here goes from every project's list. */
function saveBook(cwd: string, before: ArtifactBook, after: ArtifactBook): boolean {
  if (JSON.stringify(before) === JSON.stringify(after)) return false;
  settings.setArtifacts(cwd, after.artifacts);
  if (
    after.deleted.length !== before.deleted.length ||
    after.deleted.at(-1) !== before.deleted.at(-1)
  ) {
    settings.setDeletedArtifacts(after.deleted);
    const gone = new Set(after.deleted);
    for (const project of settings.getArtifactProjects()) {
      const list = settings.getArtifacts(project);
      const left = list.filter((record) => !gone.has(record.url));
      if (left.length !== list.length) settings.setArtifacts(project, left);
    }
    const known = new Set(before.deleted);
    for (const url of gone) if (!known.has(url)) void dropSnapshot(url);
  }
  return true;
}

/** The page's file for the renderer: only one it may open, inside the project. */
function projectFile(cwd: string, file: string | undefined): string | undefined {
  if (!file || !existsSync(file)) return undefined;
  try {
    return toRelative(cwd, resolveInside(cwd, file));
  } catch {
    return undefined;
  }
}

function stateOf(cwd: string): ArtifactsState {
  const { artifacts, deleted } = readBook(cwd);
  return {
    artifacts: artifacts.filter(isShown).map((record) => {
      const { url, title, version, updatedAt, sessionId } = record;
      const file = projectFile(cwd, record.file);
      return {
        url,
        title,
        updatedAt,
        ...(version === undefined ? {} : { version }),
        ...(file === undefined ? {} : { file }),
        ...(sessionId === undefined ? {} : { sessionId }),
      };
    }),
    deleted,
    snapshots: Object.fromEntries(
      artifacts.flatMap(({ url, snapshotAt }) => (snapshotAt ? [[url, snapshotAt]] : [])),
    ),
  };
}

/** Each window gets its own project's list; a deletion can touch several. */
function broadcast(): void {
  for (const window of allWindows()) {
    const cwd = projectPathFor(window.webContents);
    if (cwd) window.webContents.send(IpcChannel.ArtifactsChanged, stateOf(cwd));
  }
}

/** Takes the picture of a page and tells the windows; without one the card keeps its icon. */
async function picture(cwd: string, url: string, file: string): Promise<void> {
  try {
    if (!(await takeSnapshot(url, file))) return;
  } catch (error) {
    log.warn('Cannot draw an artifact:', error);
    return;
  }
  // Read again: drawing takes a second or more, and the artifact may be deleted by now.
  const artifacts = settings.getArtifacts(cwd);
  if (!artifacts.some((record) => record.url === url)) {
    await dropSnapshot(url);
    return;
  }
  settings.setArtifacts(
    cwd,
    artifacts.map((record) =>
      record.url === url ? { ...record, snapshotAt: Date.now() } : record,
    ),
  );
  broadcast();
}

/** Tried once per launch, so a page that cannot be drawn is not drawn again and again. */
const tried = new Set<string>();

/** Pictures for artifacts from before: only while the file is still what was sent. */
async function pictureOld(cwd: string): Promise<void> {
  if (!settings.getProject(cwd).trusted) return;
  for (const { url, file, snapshotAt, updatedAt } of settings.getArtifacts(cwd)) {
    if (!file || snapshotAt || tried.has(url)) continue;
    tried.add(url);
    const info = await stat(file).catch(() => null);
    if (info && info.mtimeMs <= updatedAt) await picture(cwd, url, file);
  }
}

export async function artifactSnapshot(cwd: string, url: string): Promise<string | null> {
  const known = settings.getArtifacts(cwd).some((record) => record.url === url);
  return known ? readSnapshot(url) : null;
}

export function noteArtifactEvent(cwd: string, sessionId: string, event: AgentEvent): void {
  if (
    event.type !== 'artifact_saved' &&
    event.type !== 'artifact_deleted' &&
    event.type !== 'artifacts_listed'
  ) {
    return;
  }
  const before = readBook(cwd);
  const after = applyArtifactEvent(before, event, { sessionId, at: Date.now() });
  if (saveBook(cwd, before, after)) broadcast();
  if (event.type === 'artifact_saved' && event.artifact.file) {
    tried.add(event.artifact.url);
    void picture(cwd, event.artifact.url, event.artifact.file);
  }
}

/**
 * Adds what the CLI's history on disk shows: sessions in a terminal, and sessions from before
 * this window existed. Kept from then on, because the CLI clears its history (D-169).
 */
export async function listArtifacts(cwd: string): Promise<ArtifactsState> {
  const folder = findProjectFolder(cwd, historyRoot());
  if (folder) {
    try {
      const past = await findArtifactEvents(folder);
      const before = readBook(cwd);
      const after = past.reduce(
        (book, { event, sessionId, at }) => applyArtifactEvent(book, event, { sessionId, at }),
        before,
      );
      saveBook(cwd, before, after);
    } catch (error) {
      log.warn('Cannot read artifacts from history:', error);
    }
  }
  void pictureOld(cwd);
  return stateOf(cwd);
}

export async function deleteProjectArtifact(cwd: string, url: string): Promise<void> {
  const record = settings.getArtifacts(cwd).find((item) => item.url === url);
  if (!record) throw new Error('This artifact is not in the project');
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  await claudeProvider.deleteArtifact(install.path, record);
  // Read again: a session may have added something while this one was being deleted.
  const before = readBook(cwd);
  saveBook(cwd, before, dropArtifact(before, url));
  broadcast();
}

export function hideArtifact(cwd: string, url: string): void {
  const artifacts = settings
    .getArtifacts(cwd)
    .map((record) => (record.url === url ? { ...record, hiddenAt: Date.now() } : record));
  settings.setArtifacts(cwd, artifacts);
  broadcast();
}
