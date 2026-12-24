import { readdir, readFile, stat } from 'node:fs/promises';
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

/** By file; a finished session never changes, so it is read once per run. */
const cache = new Map<string, { stamp: string; events: PastArtifactEvent[] }>();

/** What the sessions in the CLI's folder of a project did with artifacts, oldest first. */
export async function findArtifactEvents(folder: string): Promise<PastArtifactEvent[]> {
  const found: PastArtifactEvent[] = [];
  for (const name of await readdir(folder)) {
    if (!name.endsWith('.jsonl')) continue;
    const file = path.join(folder, name);
    try {
      const { size, mtimeMs } = await stat(file);
      const stamp = `${size}:${mtimeMs}`;
      let entry = cache.get(file);
      if (entry?.stamp !== stamp) {
        const events = readArtifactEvents(
          await readFile(file, 'utf8'),
          name.slice(0, -'.jsonl'.length),
        );
        entry = { stamp, events };
        cache.set(file, entry);
      }
      found.push(...entry.events);
    } catch {
      // Deleted or locked meanwhile: the other sessions still count.
    }
  }
  return found.sort((a, b) => a.at - b.at);
}
