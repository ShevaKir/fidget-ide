import { app, type WebContents } from 'electron';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { PermissionMode, RequestResponse } from '../../shared/agent/events';
import {
  IpcChannel,
  type ImageAttachment,
  type SessionConfig,
  type SessionSummary,
} from '../../shared/ipc';
import { settings } from '../settings';
import { findProjectFolder, listSessions, loadTranscript } from './claude/history';
import { claudeProvider } from './claude/provider';
import type { SessionHandle } from './provider';

interface RunningSession {
  owner: WebContents;
  handle: SessionHandle;
}

const running = new Map<string, RunningSession>();
/** A session whose process ended is resumed rather than created again. */
const started = new Set<string>();

function historyRoot(): string | undefined {
  return app.isPackaged ? undefined : process.env['FIDGET_CLAUDE_PROJECTS'];
}

async function startSession(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  config: SessionConfig,
): Promise<SessionHandle> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');

  const handle = claudeProvider.startSession(install.path, {
    cwd,
    sessionId,
    resume: config.resume || started.has(sessionId),
    mode: config.mode,
    model: config.model,
    onEvent: (event) => {
      if (!contents.isDestroyed()) {
        contents.send(IpcChannel.AgentEvent, { sessionId, event });
      }
    },
    onExit: () => running.delete(sessionId),
  });
  started.add(sessionId);
  running.set(sessionId, { owner: contents, handle });
  return handle;
}

/** Sessions belong to one window; another window must not reach them. */
function owned(contents: WebContents, sessionId: string): SessionHandle | undefined {
  const session = running.get(sessionId);
  return session?.owner === contents ? session.handle : undefined;
}

export async function sendToSession(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  text: string,
  images: ImageAttachment[],
  config: SessionConfig,
): Promise<void> {
  if (running.has(sessionId) && !owned(contents, sessionId)) {
    throw new Error('This session belongs to another window');
  }
  const handle =
    owned(contents, sessionId) ?? (await startSession(contents, cwd, sessionId, config));
  handle.send(text, images);
}

export function interruptSession(contents: WebContents, sessionId: string): void {
  owned(contents, sessionId)?.interrupt();
}

export function respondToRequest(
  contents: WebContents,
  sessionId: string,
  requestId: string,
  response: RequestResponse,
): void {
  owned(contents, sessionId)?.respond(requestId, response);
}

/** Before the first message there is no process yet; the choice goes in with that message. */
export function setSessionMode(
  contents: WebContents,
  sessionId: string,
  mode: PermissionMode,
): void {
  owned(contents, sessionId)?.setMode(mode);
}

export function setSessionModel(
  contents: WebContents,
  sessionId: string,
  model: string | null,
): void {
  owned(contents, sessionId)?.setModel(model);
}

function requireOwned(contents: WebContents, sessionId: string): SessionHandle {
  const handle = owned(contents, sessionId);
  if (!handle) throw new Error('The session is not running');
  return handle;
}

export function deleteMemory(contents: WebContents, sessionId: string, id: string) {
  return requireOwned(contents, sessionId).deleteMemory(id);
}

export function updateMemory(contents: WebContents, sessionId: string, id: string, body: string) {
  return requireOwned(contents, sessionId).updateMemory(id, body);
}

export function remember(contents: WebContents, sessionId: string, text: string) {
  return requireOwned(contents, sessionId).remember(text);
}

export function closeSession(contents: WebContents, sessionId: string): void {
  owned(contents, sessionId)?.stop();
  running.delete(sessionId);
}

/** Removes a session from Claude Code's own history, so `claude --resume` loses it too. */
export async function deleteSession(cwd: string, sessionId: string): Promise<void> {
  if (running.has(sessionId)) throw new Error('Stop the session before deleting it');
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) return;
  await rm(path.join(folder, `${sessionId}.jsonl`), { force: true });
  await rm(path.join(folder, sessionId), { recursive: true, force: true });
}

export function stopSessionsOf(contents: WebContents): void {
  for (const [id, session] of running) {
    if (session.owner === contents) {
      session.handle.stop();
      running.delete(id);
    }
  }
}

export function stopAllSessions(): void {
  for (const [id, session] of running) {
    session.handle.stop();
    running.delete(id);
  }
}

export function sessionHistory(cwd: string): SessionSummary[] {
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) return [];
  const titles = settings.getProject(cwd).titles ?? {};
  return listSessions(folder).map((session) => ({
    ...session,
    title: titles[session.id] ?? session.title,
  }));
}

export function loadSession(cwd: string, sessionId: string) {
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) throw new Error('No history for this project');
  return loadTranscript(folder, sessionId);
}
