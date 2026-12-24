import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import log from 'electron-log/main';
import type { AgentEvent } from '../../shared/agent/events';
import {
  IpcChannel,
  type ArtifactsState,
  type OtherArtifacts,
  type ProjectArtifact,
} from '../../shared/ipc';
import { findAllArtifactEvents, findArtifactEvents } from '../agent/claude/artifact-history';
import { findProjectFolder } from '../agent/claude/history';
import { claudeProvider } from '../agent/claude/provider';
import { historyRoot } from '../agent/sessions';
import { resolveInside, toRelative } from '../projects/tree';
import { settings } from '../settings';
import { allWindows, projectPathFor } from '../windows';
import { collectOthers, type OtherRecord } from './others';
import {
  applyArtifactEvent,
  dropArtifact,
  isShown,
  upsertArtifact,
  type ArtifactBook,
  type ArtifactRecord,
} from './records';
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

function describe(cwd: string, record: ArtifactRecord): ProjectArtifact {
  const { url, title, version, updatedAt, sessionId, kind } = record;
  const file = projectFile(cwd, record.file);
  return {
    url,
    title,
    updatedAt,
    ...(version === undefined ? {} : { version }),
    ...(file === undefined ? {} : { file }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(kind === undefined ? {} : { kind }),
  };
}

function stateOf(cwd: string): ArtifactsState {
  const { artifacts, deleted } = readBook(cwd);
  return {
    artifacts: artifacts.filter(isShown).map((record) => describe(cwd, record)),
    deleted,
    snapshots: Object.fromEntries(
      settings
        .getArtifactProjects()
        .flatMap(settings.getArtifacts)
        .flatMap(({ url, snapshotAt }) => (snapshotAt ? [[url, snapshotAt]] : [])),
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

export async function artifactSnapshot(url: string): Promise<string | null> {
  const known = settings
    .getArtifactProjects()
    .some((project) => settings.getArtifacts(project).some((record) => record.url === url));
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

async function othersOf(cwd: string): Promise<OtherRecord[]> {
  return collectOthers({
    cwd,
    own: settings.getArtifacts(cwd),
    projects: settings
      .getArtifactProjects()
      .filter((project) => project !== cwd)
      .map((project) => ({ path: project, artifacts: settings.getArtifacts(project) })),
    events: await findAllArtifactEvents(historyRoot()),
    account: settings.getAccountArtifacts(),
    deleted: settings.getDeletedArtifacts(),
  });
}

async function findOther(cwd: string, url: string): Promise<OtherRecord> {
  const record = (await othersOf(cwd)).find((item) => item.url === url);
  if (!record) throw new Error('This artifact is not on the lists');
  return record;
}

/** Artifacts of other projects and of the account, without asking claude.ai. */
export async function listOtherArtifacts(cwd: string): Promise<OtherArtifacts> {
  const scratch = settings.getScratch();
  const refreshedAt = settings.getAccountArtifacts()?.at;
  return {
    artifacts: (await othersOf(cwd)).map(({ project, ...record }) => ({
      ...describe(cwd, record),
      // The folder of a quick session has a name nobody chose (D-167).
      ...(project === undefined || project in scratch ? {} : { project: path.basename(project) }),
    })),
    ...(refreshedAt === undefined ? {} : { refreshedAt }),
  };
}

export async function refreshAccountArtifacts(cwd: string): Promise<OtherArtifacts> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  const artifacts = await claudeProvider.listAccountArtifacts(install.path);
  settings.setAccountArtifacts({ at: Date.now(), artifacts });
  return listOtherArtifacts(cwd);
}

/** Only Fidget IDE knows which project a page belongs to: nothing changes on claude.ai. */
export async function addArtifact(cwd: string, url: string): Promise<void> {
  const record: OtherRecord = { ...(await findOther(cwd, url)) };
  delete record.project;
  delete record.hiddenAt;
  delete record.removedAt;
  const rest = settings.getArtifacts(cwd).filter((item) => item.url !== url);
  settings.setArtifacts(cwd, upsertArtifact(rest, record));
  broadcast();
}

export function removeArtifact(cwd: string, url: string): void {
  // A page changed on a faster clock must not come straight back.
  const mark = (record: ArtifactRecord) => Math.max(Date.now(), record.updatedAt);
  settings.setArtifacts(
    cwd,
    settings
      .getArtifacts(cwd)
      .map((record) => (record.url === url ? { ...record, removedAt: mark(record) } : record)),
  );
  broadcast();
}

export async function deleteProjectArtifact(cwd: string, url: string): Promise<void> {
  const record =
    settings.getArtifacts(cwd).find((item) => item.url === url) ?? (await findOther(cwd, url));
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  await claudeProvider.deleteArtifact(install.path, record);
  // Read again: a session may have added something while this one was being deleted.
  const before = readBook(cwd);
  saveBook(cwd, before, dropArtifact(before, url));
  broadcast();
}

/** Off every list here: the user saw that claude.ai no longer has it. */
export async function hideArtifact(cwd: string, url: string): Promise<void> {
  const artifacts = settings.getArtifacts(cwd);
  const known = artifacts.find((record) => record.url === url) ?? (await findOther(cwd, url));
  const record: OtherRecord = { ...known, hiddenAt: Math.max(Date.now(), known.updatedAt) };
  delete record.project;
  settings.setArtifacts(cwd, [...artifacts.filter((item) => item.url !== url), record]);
  const account = settings.getAccountArtifacts();
  if (account) {
    const left = account.artifacts.filter((item) => item.url !== url);
    settings.setAccountArtifacts({ ...account, artifacts: left });
  }
  broadcast();
}
