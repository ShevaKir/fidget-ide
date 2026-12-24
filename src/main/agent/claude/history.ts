import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { AgentEvent } from '../../../shared/agent/events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  type Transcript,
} from '../../../shared/agent/transcript';
import { imageTypes, type SessionSummary } from '../../../shared/ipc';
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

const imageBlock = z.object({
  type: z.literal('image'),
  source: z.object({
    type: z.literal('base64'),
    media_type: z.enum(imageTypes),
    data: z.string(),
  }),
});

/** A prompt sent into a running turn: the CLI keeps it as an attachment, not as a message. */
const queuedPrompt = z.object({
  type: z.literal('attachment'),
  attachment: z.object({
    type: z.literal('queued_command'),
    commandMode: z.literal('prompt'),
    prompt: z.unknown(),
  }),
});

interface Prompt {
  text: string;
  /** Data URLs, as the stream shows them. */
  images: string[];
}

/** Commands and system reminders are stored as user messages wrapped in tags. */
function promptOf(content: unknown): Prompt | null {
  const blocks = Array.isArray(content) ? (content as { type?: string; text?: string }[]) : [];
  const text = (
    typeof content === 'string'
      ? content
      : blocks
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('\n')
  ).trim();
  const images = blocks.flatMap((block) => {
    const image = imageBlock.safeParse(block);
    if (!image.success) return [];
    const { media_type: mediaType, data } = image.data.source;
    return [`data:${mediaType};base64,${data}`];
  });
  return (text || images.length > 0) && !text.startsWith('<') ? { text, images } : null;
}

function userPrompt(line: HistoryLine): Prompt | null {
  if (line.type !== 'user' || line.isMeta || line.isSidechain) return null;
  return promptOf(line.message?.content);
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
      const text = userPrompt(line)?.text;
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
    if (line.isSidechain) continue;
    const queued = queuedPrompt.safeParse(line);
    if (queued.success) {
      const prompt = promptOf(queued.data.attachment.prompt);
      if (prompt) {
        const id = line.uuid ?? prompt.text;
        transcript = addUserMessage(transcript, id, prompt.text, prompt.images);
      }
      continue;
    }
    if (line.type !== 'user' && line.type !== 'assistant') continue;

    const prompt = userPrompt(line);
    if (prompt) {
      const id = line.uuid ?? prompt.text;
      transcript = addUserMessage(transcript, id, prompt.text, prompt.images);
    }

    const events: AgentEvent[] = normalizer.normalize(line);
    transcript = events.reduce(applyAgentEvent, transcript);
  }
  return { ...transcript, status: 'idle', turnActive: false };
}
