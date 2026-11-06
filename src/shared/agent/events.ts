/** Provider-neutral session events. The UI never sees CLI-specific messages. */
export type AgentEvent =
  | { type: 'session_started'; sessionId: string; model: string; cliVersion: string }
  | { type: 'assistant_delta'; messageId: string; text: string }
  | { type: 'assistant_text'; messageId: string; text: string }
  | { type: 'thinking'; messageId: string; text: string; durationMs?: number }
  | { type: 'tool_call'; toolUseId: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; output: string; isError: boolean }
  | { type: 'tasks_changed'; count: number }
  | { type: 'turn_finished'; outcome: 'success' | 'interrupted' | 'error'; message?: string }
  | { type: 'error'; message: string };

export type SessionStatus = 'idle' | 'running' | 'done' | 'error';
