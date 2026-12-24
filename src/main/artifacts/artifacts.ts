import log from 'electron-log/main';
import type { AgentEvent } from '../../shared/agent/events';
import { IpcChannel, type ArtifactsState } from '../../shared/ipc';
import { findArtifactEvents } from '../agent/claude/artifact-history';
import { findProjectFolder } from '../agent/claude/history';
import { claudeProvider } from '../agent/claude/provider';
import { historyRoot } from '../agent/sessions';
import { settings } from '../settings';
import { allWindows, projectPathFor } from '../windows';
import { applyArtifactEvent, dropArtifact, isShown, type ArtifactBook } from './records';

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
  }
  return true;
}

function stateOf(cwd: string): ArtifactsState {
  const { artifacts, deleted } = readBook(cwd);
  return {
    artifacts: artifacts.filter(isShown).map(({ url, title, version, updatedAt, sessionId }) => ({
      url,
      title,
      updatedAt,
      ...(version === undefined ? {} : { version }),
      ...(sessionId === undefined ? {} : { sessionId }),
    })),
    deleted,
  };
}

/** Each window gets its own project's list; a deletion can touch several. */
function broadcast(): void {
  for (const window of allWindows()) {
    const cwd = projectPathFor(window.webContents);
    if (cwd) window.webContents.send(IpcChannel.ArtifactsChanged, stateOf(cwd));
  }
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
