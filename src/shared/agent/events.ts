/** Provider-neutral session events. The UI never sees CLI-specific messages. */
export type AgentEvent =
  | {
      type: 'session_started';
      sessionId: string;
      model: string;
      cliVersion: string;
      commands: string[];
    }
  | { type: 'commands_changed'; commands: string[] }
  | { type: 'assistant_delta'; messageId: string; text: string }
  | { type: 'assistant_text'; messageId: string; text: string }
  | { type: 'thinking'; messageId: string; text: string; durationMs?: number }
  | { type: 'tool_call'; toolUseId: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; output: string; isError: boolean }
  | { type: 'permission_request'; request: PermissionRequest }
  | { type: 'question_request'; requestId: string; questions: Question[] }
  | { type: 'request_cancelled'; requestId: string }
  | { type: 'mode_changed'; mode: PermissionMode }
  | { type: 'model_observed'; model: string }
  | { type: 'tasks_changed'; count: number }
  | { type: 'turn_finished'; outcome: 'success' | 'interrupted' | 'error'; message?: string }
  | { type: 'error'; message: string };

export type SessionStatus = 'idle' | 'running' | 'waiting' | 'done' | 'error';

/** `manual` asks before every sensitive action; the CLI calls this mode `default`. */
export const permissionModes = ['manual', 'acceptEdits', 'auto', 'plan'] as const;
export type PermissionMode = (typeof permissionModes)[number];

export interface PermissionRequest {
  requestId: string;
  toolUseId?: string;
  tool: string;
  input: unknown;
  description?: string;
  /** Whether a lasting allow rule can be saved (D-020). */
  canAlwaysAllow: boolean;
}

export interface Question {
  question: string;
  options: { label: string; description?: string }[];
  multiSelect: boolean;
}

export type RequestResponse =
  | { kind: 'allow' }
  | { kind: 'allowAlways' }
  | { kind: 'deny'; message: string }
  | { kind: 'answer'; answers: Record<string, string> };
