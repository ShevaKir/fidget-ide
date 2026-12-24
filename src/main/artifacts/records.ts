import { z } from 'zod';
import type { AgentEvent } from '../../shared/agent/events';

const artifactRecord = z.object({
  url: z.string(),
  artifactId: z.string().optional(),
  title: z.string(),
  version: z.number().optional(),
  file: z.string().optional(),
  sessionId: z.string().optional(),
  updatedAt: z.number(),
  /** When the picture of its page was taken; the picture is a file of its own. */
  snapshotAt: z.number().optional(),
  /** When the user took it off the list; a newer version brings it back. */
  hiddenAt: z.number().optional(),
  /** When the user moved it out of the project; it stays among the other artifacts. */
  removedAt: z.number().optional(),
  /** What claude.ai calls it, such as "Docs"; absent for a plain page. */
  kind: z.string().optional(),
});
export type ArtifactRecord = z.infer<typeof artifactRecord>;

/** Enough for old cards to say "deleted" without growing forever. */
const DELETED_KEPT = 500;

export function parseArtifacts(value: unknown): ArtifactRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = artifactRecord.safeParse(item);
    return record.success ? [record.data] : [];
  });
}

export function parseDeletedArtifacts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((url): url is string => typeof url === 'string') : [];
}

/** One record per link. The newer one wins; what only the older one knows stays. */
export function upsertArtifact(list: ArtifactRecord[], next: ArtifactRecord): ArtifactRecord[] {
  const old = list.find((record) => record.url === next.url);
  const [older, newer] = old && old.updatedAt > next.updatedAt ? [next, old] : [old, next];
  const record: ArtifactRecord = { ...older, ...newer };
  return [...list.filter((item) => item.url !== next.url), record].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

export function isHidden(record: ArtifactRecord): boolean {
  return record.hiddenAt !== undefined && record.updatedAt <= record.hiddenAt;
}

/** In the project's own list; a newer version brings a hidden or removed one back. */
export function isShown(record: ArtifactRecord): boolean {
  const removed = record.removedAt !== undefined && record.updatedAt <= record.removedAt;
  return !removed && !isHidden(record);
}

export interface ArtifactBook {
  artifacts: ArtifactRecord[];
  deleted: string[];
}

/** Applies what a session did, live or read from history. */
export function applyArtifactEvent(
  book: ArtifactBook,
  event: AgentEvent,
  { sessionId, at }: { sessionId: string; at: number },
): ArtifactBook {
  const put = (record: ArtifactRecord): ArtifactBook =>
    // A deleted link never comes back: the same file published again gets a new one.
    book.deleted.includes(record.url)
      ? book
      : { ...book, artifacts: upsertArtifact(book.artifacts, record) };
  switch (event.type) {
    case 'artifact_saved': {
      const { url, title, artifactId, version, file } = event.artifact;
      return put({
        url,
        title,
        sessionId,
        updatedAt: at,
        ...(artifactId === undefined ? {} : { artifactId }),
        ...(version === undefined ? {} : { version }),
        ...(file === undefined ? {} : { file }),
      });
    }
    case 'artifacts_listed':
      return event.artifacts.reduce((current, listed) => {
        if (current.deleted.includes(listed.url)) return current;
        const record = { ...listed, sessionId };
        return { ...current, artifacts: upsertArtifact(current.artifacts, record) };
      }, book);
    case 'artifact_deleted': {
      const known = book.artifacts.find(
        (record) => record.url === event.ref || record.artifactId === event.ref,
      );
      const url = known?.url ?? (event.ref.startsWith('https://') ? event.ref : null);
      return url === null ? book : dropArtifact(book, url);
    }
    default:
      return book;
  }
}

export function dropArtifact(book: ArtifactBook, url: string): ArtifactBook {
  return {
    artifacts: book.artifacts.filter((record) => record.url !== url),
    deleted: [...book.deleted.filter((item) => item !== url), url].slice(-DELETED_KEPT),
  };
}
