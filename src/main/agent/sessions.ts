import type { WebContents } from 'electron';
import type { PermissionMode, RequestResponse } from '../../shared/agent/events';
import { IpcChannel, type SessionConfig } from '../../shared/ipc';
import { claudeProvider } from './claude/provider';
import type { SessionHandle } from './provider';

const sessions = new Map<WebContents, SessionHandle>();

async function startFor(
  contents: WebContents,
  cwd: string,
  config: SessionConfig,
): Promise<SessionHandle> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');

  const handle = claudeProvider.startSession(install.path, {
    cwd,
    ...config,
    onEvent: (event) => {
      if (!contents.isDestroyed()) contents.send(IpcChannel.AgentEvent, event);
    },
  });
  sessions.set(contents, handle);
  contents.once('destroyed', () => stopSession(contents));
  return handle;
}

export async function sendToSession(
  contents: WebContents,
  cwd: string,
  text: string,
  config: SessionConfig,
): Promise<void> {
  const session = sessions.get(contents) ?? (await startFor(contents, cwd, config));
  session.send(text);
}

export function interruptSession(contents: WebContents): void {
  sessions.get(contents)?.interrupt();
}

export function respondToRequest(
  contents: WebContents,
  requestId: string,
  response: RequestResponse,
): void {
  sessions.get(contents)?.respond(requestId, response);
}

/** Before the first message there is no process yet; the choice goes in with that message. */
export function setSessionMode(contents: WebContents, mode: PermissionMode): void {
  sessions.get(contents)?.setMode(mode);
}

export function setSessionModel(contents: WebContents, model: string | null): void {
  sessions.get(contents)?.setModel(model);
}

function stopSession(contents: WebContents): void {
  sessions.get(contents)?.stop();
  sessions.delete(contents);
}

export function stopAllSessions(): void {
  for (const contents of sessions.keys()) stopSession(contents);
}
