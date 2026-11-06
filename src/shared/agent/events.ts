/** Provider-neutral session events. The UI never sees CLI-specific messages. */
export type AgentEvent =
  | { type: 'session_started'; sessionId: string; model: string; cliVersion: string }
  | { type: 'assistant_delta'; messageId: string; text: string }
  | { type: 'assistant_text'; messageId: string; text: string }
  | { type: 'turn_finished'; outcome: 'success' | 'error'; message?: string }
  | { type: 'error'; message: string };

export type SessionStatus = 'idle' | 'running' | 'done' | 'error';
