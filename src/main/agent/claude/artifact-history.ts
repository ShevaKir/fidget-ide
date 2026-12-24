import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '../../../shared/agent/events';
import { ClaudeNormalizer } from './normalizer';

export interface PastArtifactEvent {
  sessionId: string;
  at: number;
  event: Extract<AgentEvent, { type: 'artifact_saved' | 'artifact_deleted' }>;
}

interface HistoryLine {
  type?: string;
  timestamp?: string;
}

/** Sessions run to megabytes, so only lines that can be about artifacts are parsed. */
function mayMatter(line: string): boolean {
  return line.includes('rtifact') || line.includes('\\"deleted\\":true');
}

export function readArtifactEvents(text: string, sessionId: string): PastArtifactEvent[] {
  const normalizer = new ClaudeNormalizer();
  return text
    .split('\n')
    .filter(mayMatter)
    .flatMap((raw): PastArtifactEvent[] => {
      let line: HistoryLine;
      try {
        line = JSON.parse(raw) as HistoryLine;
      } catch {
        return [];
      }
      if (line.type !== 'user' && line.type !== 'assistant') return [];
      const at = Date.parse(line.timestamp ?? '') || 0;
      return normalizer
        .normalize(line)
        .flatMap((event) =>
          event.type === 'artifact_saved' || event.type === 'artifact_deleted'
            ? [{ sessionId, at, event }]
            : [],
        );
    });
}

/** The folder a session was started in: its first line that names one. */
function startFolder(text: string): string | undefined {
  const found = /"cwd":("(?:[^"\\]|\\.)*")/.exec(text)?.[1];
  return found === undefined ? undefined : (JSON.parse(found) as string);
}

interface SessionFile {
  stamp: string;
  cwd?: string | undefined;
  events: PastArtifactEvent[];
}

/** By file; a finished session never changes, so it is read once per run. */
const cache = new Map<string, SessionFile>();

async function readSessions(folder: string): Promise<SessionFile[]> {
  const found: SessionFile[] = [];
  for (const name of await readdir(folder)) {
    if (!name.endsWith('.jsonl')) continue;
    const file = path.join(folder, name);
    try {
      const { size, mtimeMs } = await stat(file);
      const stamp = `${size}:${mtimeMs}`;
      let entry = cache.get(file);
      if (entry?.stamp !== stamp) {
        const bytes = await readFile(file);
        if (bytes.includes('rtifact')) {
          const text = bytes.toString('utf8');
          const events = readArtifactEvents(text, name.slice(0, -'.jsonl'.length));
          entry = { stamp, events, cwd: events.length > 0 ? startFolder(text) : undefined };
        } else {
          entry = { stamp, events: [] };
        }
        cache.set(file, entry);
      }
      found.push(entry);
    } catch {
      // Deleted or locked meanwhile: the other sessions still count.
    }
  }
  return found;
}

/** What the sessions in the CLI's folder of a project did with artifacts, oldest first. */
export async function findArtifactEvents(folder: string): Promise<PastArtifactEvent[]> {
  const sessions = await readSessions(folder);
  return sessions.flatMap(({ events }) => events).sort((a, b) => a.at - b.at);
}

/** The same for every project the CLI remembers, with the folder of each. */
export async function findAllArtifactEvents(
  rootOverride?: string,
): Promise<(PastArtifactEvent & { cwd?: string | undefined })[]> {
  const root = rootOverride ?? path.join(homedir(), '.claude/projects');
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found: (PastArtifactEvent & { cwd?: string | undefined })[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    for (const { cwd, events } of await readSessions(path.join(root, entry.name))) {
      found.push(...events.map((event) => ({ ...event, cwd })));
    }
  }
  return found.sort((a, b) => a.at - b.at);
}
