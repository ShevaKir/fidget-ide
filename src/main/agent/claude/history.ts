import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '../../../shared/agent/events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  type Transcript,
} from '../../../shared/agent/transcript';
import type { SessionSummary } from '../../../shared/ipc';
import { ClaudeNormalizer } from './normalizer';

const MAX_SESSIONS = 100;
const MAX_TITLE_LENGTH = 80;

interface HistoryLine {
  type?: string;
  uuid?: string;
  cwd?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  totalCostUSD?: number;
  message?: { content?: unknown };
}

function parseLines(text: string): HistoryLine[] {
  return text.split('\n').flatMap((line) => {
    if (!line) return [];
    try {
      return [JSON.parse(line) as HistoryLine];
    } catch {
      return [];
    }
  });
}

function projectsRoot(override: string | undefined): string {
  return override ?? path.join(homedir(), '.claude/projects');
}

function firstCwd(folder: string): string | null {
  const file = readdirSync(folder).find((name) => name.endsWith('.jsonl'));
  if (!file) return null;
  const line = parseLines(readFileSync(path.join(folder, file), 'utf8')).find((item) => item.cwd);
  return line?.cwd ?? null;
}

/** The CLI's folder naming is internal, so a guess is confirmed against the recorded cwd. */
export function findProjectFolder(cwd: string, rootOverride?: string): string | null {
  const root = projectsRoot(rootOverride);
  if (!existsSync(root)) return null;

  const guess = path.join(root, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  if (existsSync(guess)) return guess;

  for (const name of readdirSync(root)) {
    const folder = path.join(root, name);
    if (statSync(folder).isDirectory() && firstCwd(folder) === cwd) return folder;
  }
  return null;
}

/** Commands and system reminders are stored as user messages wrapped in tags. */
function userText(line: HistoryLine): string | null {
  if (line.isMeta || line.isSidechain) return null;
  const content = line.message?.content;
  const blocks = Array.isArray(content) ? (content as { type?: string; text?: string }[]) : [];
  const text =
    typeof content === 'string'
      ? content
      : blocks
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('\n');
  const trimmed = text.trim();
  return trimmed && !trimmed.startsWith('<') ? trimmed : null;
}

export function listSessions(folder: string): SessionSummary[] {
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => {
      const file = path.join(folder, name);
      return { file, id: name.slice(0, -'.jsonl'.length), updatedAt: statSync(file).mtimeMs };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SESSIONS);

  return files.flatMap(({ file, id, updatedAt }) => {
    const lines = parseLines(readFileSync(file, 'utf8'));
    const first = lines.flatMap((line) => {
      const text = line.type === 'user' ? userText(line) : null;
      return text ? [text] : [];
    })[0];
    if (!first) return [];
    const cost = lines.findLast((line) => line.type === 'cost-state')?.totalCostUSD;
    return [
      {
        id,
        title: first.slice(0, MAX_TITLE_LENGTH),
        updatedAt,
        ...(cost === undefined ? {} : { costUsd: cost }),
      },
    ];
  });
}

/** Rebuilds a finished conversation with the same normalizer the live stream uses. */
export function loadTranscript(folder: string, sessionId: string): Transcript {
  const normalizer = new ClaudeNormalizer();
  const lines = parseLines(readFileSync(path.join(folder, `${sessionId}.jsonl`), 'utf8'));

  let transcript = emptyTranscript;
  for (const line of lines) {
    if (line.isSidechain || (line.type !== 'user' && line.type !== 'assistant')) continue;

    const text = line.type === 'user' ? userText(line) : null;
    if (text) transcript = addUserMessage(transcript, line.uuid ?? text, text);

    const events: AgentEvent[] = normalizer.normalize(line);
    transcript = events.reduce(applyAgentEvent, transcript);
  }
  return { ...transcript, status: 'idle', turnActive: false };
}
