import type { WebContents } from 'electron';
import { IpcChannel } from '../../shared/ipc';
import { claudeProvider } from './claude/provider';
import type { SessionHandle } from './provider';

const sessions = new Map<WebContents, SessionHandle>();

async function startFor(contents: WebContents, cwd: string): Promise<SessionHandle> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');

  const handle = claudeProvider.startSession(install.path, {
    cwd,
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
): Promise<void> {
  const session = sessions.get(contents) ?? (await startFor(contents, cwd));
  session.send(text);
}

export function interruptSession(contents: WebContents): void {
  sessions.get(contents)?.interrupt();
}

function stopSession(contents: WebContents): void {
  sessions.get(contents)?.stop();
  sessions.delete(contents);
}

export function stopAllSessions(): void {
  for (const contents of sessions.keys()) stopSession(contents);
}
