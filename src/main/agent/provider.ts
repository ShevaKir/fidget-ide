import type { AgentEvent } from '../../shared/agent/events';
import type { ClaudeInstall } from '../../shared/ipc';

export interface SessionOptions {
  cwd: string;
  onEvent(event: AgentEvent): void;
}

export interface SessionHandle {
  send(text: string): void;
  /** Cancels the current turn and keeps the session alive. */
  interrupt(): void;
  stop(): void;
}

/** Everything agent-specific stays behind this interface. */
export interface AgentProvider {
  id: string;
  detect(): Promise<ClaudeInstall | null>;
  startSession(executable: string, options: SessionOptions): SessionHandle;
}
