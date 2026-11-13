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
  | { type: 'model_source'; source: ModelSource; model: string | null }
  | { type: 'tasks_changed'; count: number }
  | { type: 'context_usage'; usage: ContextUsage }
  | { type: 'context_compacted' }
  | { type: 'session_cost'; costUsd: number }
  /** Subscription limits belong to the agent, not to the session; main keeps them. */
  | { type: 'rate_limits'; windows: RateLimitWindow[] }
  | { type: 'plan_changed'; plan: string }
  | { type: 'agent_tasks_changed'; tasks: AgentTask[] }
  | { type: 'instructions_changed'; files: InstructionFile[] }
  | { type: 'memory_changed'; entries: MemoryEntry[] }
  /** The agent wrote an entry during this session. */
  | { type: 'memory_saved'; entry: MemoryEntry }
  | { type: 'turn_finished'; outcome: 'success' | 'interrupted' | 'error'; message?: string }
  | { type: 'error'; message: string };

export type SessionStatus = 'idle' | 'running' | 'waiting' | 'done' | 'error';

/** `manual` asks before every sensitive action; the CLI calls this mode `default`. */
export const permissionModes = ['manual', 'acceptEdits', 'auto', 'plan'] as const;
export type PermissionMode = (typeof permissionModes)[number];

export const contextCategories = ['system', 'instructions', 'files', 'conversation'] as const;
export type ContextCategory = (typeof contextCategories)[number];

export interface ContextUsage {
  usedTokens: number;
  maxTokens: number;
  percent: number;
  /** Empty when the provider only knows the total. */
  categories: { id: ContextCategory; tokens: number }[];
}

/** Where the session's model came from. `automatic`: the agent answered with another model. */
export type ModelSource =
  'session' | 'environment' | 'managed' | 'project' | 'global' | 'default' | 'automatic';

export type AgentTaskStatus = 'pending' | 'in_progress' | 'completed';

export interface AgentTask {
  id: string;
  subject: string;
  status: AgentTaskStatus;
}

/** Where an instruction file applies; `local` is the private file next to the project one. */
export type InstructionScope = 'project' | 'local' | 'global' | 'managed' | 'other';

export interface InstructionFile {
  path: string;
  name: string;
  scope: InstructionScope;
  tokens: number;
}

export interface MemoryEntry {
  /** The file name inside the memory folder. */
  id: string;
  path: string;
  title: string;
  description: string;
  body: string;
  /** The agent's own label, such as `project` or `feedback`. */
  type: string | null;
  updatedAt: number;
}

export const rateLimitWindowIds = ['five_hour', 'seven_day'] as const;
export type RateLimitWindowId = (typeof rateLimitWindowIds)[number];

export interface RateLimitWindow {
  id: RateLimitWindowId;
  /** 0–100. */
  percent: number;
  /** ISO time, or null when the CLI did not say. */
  resetsAt: string | null;
}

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
