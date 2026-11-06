import type { AgentEvent, PermissionMode, RequestResponse } from '../../shared/agent/events';
import type { ClaudeInstall } from '../../shared/ipc';

export interface SessionOptions {
  cwd: string;
  mode: PermissionMode;
  model: string | null;
  onEvent(event: AgentEvent): void;
}

export interface SessionHandle {
  send(text: string): void;
  /** Cancels the current turn and keeps the session alive. */
  interrupt(): void;
  respond(requestId: string, response: RequestResponse): void;
  setMode(mode: PermissionMode): void;
  setModel(model: string | null): void;
  stop(): void;
}

/** Everything agent-specific stays behind this interface. */
export interface AgentProvider {
  id: string;
  detect(): Promise<ClaudeInstall | null>;
  startSession(executable: string, options: SessionOptions): SessionHandle;
}
