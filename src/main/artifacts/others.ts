import { z } from 'zod';
import type { AccountArtifact, AgentEvent } from '../../shared/agent/events';
import {
  applyArtifactEvent,
  isHidden,
  isShown,
  upsertArtifact,
  type ArtifactRecord,
} from './records';

const accountList = z.object({
  at: z.number(),
  artifacts: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      updatedAt: z.number(),
      artifactId: z.string().optional(),
      kind: z.string().optional(),
    }),
  ),
});

/** What claude.ai listed the last time the user asked. */
export interface AccountList {
  at: number;
  artifacts: AccountArtifact[];
}

export function parseAccountList(value: unknown): AccountList | null {
  const list = accountList.safeParse(value);
  return list.success ? (list.data as AccountList) : null;
}

/** The shorter of the limits the helper asks with: a longer list may be cut off. */
const FULL_LIST = 200;
/** The clocks here and on claude.ai differ a little. */
const CLOCK_MS = 60_000;

export interface OtherRecord extends ArtifactRecord {
  /** The folder it was made in, when known. */
  project?: string | undefined;
}

interface Sources {
  /** The folder of the window and everything recorded for it, hidden ones too. */
  cwd: string;
  own: ArtifactRecord[];
  /** Records of the other projects opened in Fidget IDE. */
  projects: { path: string; artifacts: ArtifactRecord[] }[];
  /** What the CLI's history of all projects tells, oldest first. */
  events: { sessionId: string; at: number; event: AgentEvent; cwd?: string | undefined }[];
  account: AccountList | null;
  deleted: string[];
}

/** Every artifact known here that is not in this project's own list, newest first. */
export function collectOthers(sources: Sources): OtherRecord[] {
  const { cwd, own, projects, events, account } = sources;
  const makers = new Map<string, { at: number; path: string | undefined }>();
  const made = (url: string, at: number, path: string | undefined) => {
    if (at >= (makers.get(url)?.at ?? 0)) makers.set(url, { at, path });
  };

  let book = { artifacts: [] as ArtifactRecord[], deleted: sources.deleted };
  for (const { sessionId, at, event, cwd: folder } of events) {
    if (folder === cwd) continue;
    book = applyArtifactEvent(book, event, { sessionId, at });
    if (event.type === 'artifact_saved') made(event.artifact.url, at, folder);
  }

  const gone = new Set(book.deleted);
  const listed = new Set(account?.artifacts.map(({ url }) => url));
  const complete = account !== null && account.artifacts.length < FULL_LIST;
  const inProject = new Set<string>();
  let found = book.artifacts;
  for (const { path, artifacts } of projects) {
    for (const record of artifacts) {
      if (gone.has(record.url)) continue;
      if (isHidden(record)) gone.add(record.url);
      else {
        found = upsertArtifact(found, record);
        if (isShown(record)) made(record.url, record.updatedAt, path);
      }
    }
  }
  for (const record of own) {
    if (isShown(record)) inProject.add(record.url);
    else if (isHidden(record)) gone.add(record.url);
    else found = upsertArtifact(found, record);
  }

  const byUrl = new Map(found.map((record) => [record.url, record]));
  for (const item of account?.artifacts ?? []) {
    const known = byUrl.get(item.url);
    const changed = known !== undefined && item.updatedAt > known.updatedAt + CLOCK_MS;
    const merged: ArtifactRecord = {
      ...known,
      ...item,
      updatedAt: Math.max(item.updatedAt, known?.updatedAt ?? 0),
    };
    // Changed somewhere else since: the number here is no longer the page's.
    if (changed) delete merged.version;
    byUrl.set(item.url, merged);
  }

  const deleted = new Set(book.deleted);
  return [...byUrl.values()]
    .filter(({ url, updatedAt }) => {
      if (inProject.has(url) || deleted.has(url)) return false;
      if (listed.has(url)) return true;
      // The full list did not have it: deleted on claude.ai or in another place.
      return !gone.has(url) && !(complete && updatedAt < account.at);
    })
    .map((record) => ({ ...record, project: makers.get(record.url)?.path }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
