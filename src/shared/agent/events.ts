import type { AutocompactInfo } from './autocompact';

/** Provider-neutral session events. The UI never sees CLI-specific messages. */
/**
 * `connecting` until the CLI's bridge reports `connected`; `url` opens the session on
 * claude.ai. `failed` carries the CLI's reason.
 */
export interface RemoteControl {
  status: 'off' | 'connecting' | 'connected' | 'failed';
  url?: string;
  error?: string;
}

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
  /** `parentToolUseId`: a call made by a subagent, nested under the call that started it. */
  | { type: 'tool_call'; toolUseId: string; name: string; input: unknown; parentToolUseId?: string }
  | {
      type: 'tool_result';
      toolUseId: string;
      output: string;
      isError: boolean;
      parentToolUseId?: string;
    }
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
  /** Why a tool call ran or was blocked (0.2.3). */
  | { type: 'permission_decision'; decision: PermissionDecision }
  | { type: 'permission_rules'; rules: PermissionRule[] }
  | { type: 'mcp_changed'; servers: McpServer[] }
  | { type: 'skills_changed'; skills: SkillInfo[] }
  | { type: 'hooks_changed'; hooks: HookConfig[] }
  /** Subagent types the agent can start, such as `Explore` or a project's own. */
  | { type: 'agents_changed'; agents: AgentInfo[] }
  /** Remote Control: the session can be driven from claude.ai or the phone app. */
  | { type: 'remote_control'; remote: RemoteControl }
  | { type: 'hook_run'; run: HookRun }
  | { type: 'agent_settings'; sandbox: boolean | null; errors: SettingsProblem[] }
  /** Subscription limits belong to the agent, not to the session; main keeps them. */
  | { type: 'rate_limits'; windows: RateLimitWindow[] }
  | { type: 'plan_changed'; plan: string }
  | { type: 'agent_tasks_changed'; tasks: AgentTask[] }
  | { type: 'instructions_changed'; files: InstructionFile[] }
  | { type: 'memory_changed'; entries: MemoryEntry[] }
  /** The agent wrote an entry during this session. */
  | { type: 'memory_saved'; entry: MemoryEntry }
  /** A message sent during a turn reached the agent: inside that turn, or as the start of the next. */
  | { type: 'user_message'; id: string; text: string }
  /** The agent created an artifact on claude.ai or put a new version there (D-169). */
  | { type: 'artifact_saved'; toolUseId: string; artifact: SavedArtifact }
  /** `ref` is the artifact's link or its id: the CLI answers with either. */
  | { type: 'artifact_deleted'; ref: string }
  /** What the CLI remembers for this session; also names artifacts no result described. */
  | { type: 'artifacts_listed'; artifacts: ListedArtifact[] }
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
  /** The auto-compact window, which can be smaller than the model's (D-151). */
  maxTokens: number;
  percent: number;
  /** Empty when the provider only knows the total. */
  categories: { id: ContextCategory; tokens: number }[];
  /** Missing when the provider does not report it. */
  autocompact?: AutocompactInfo;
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

/**
 * `rule`: an allow or deny rule, or the CLI's own list of safe commands; the two look the same.
 * `mode`: the permission mode allows it, such as reading project files in Ask mode.
 * `classifier`: auto mode decided. `user`: the user answered a request. `hook`: a hook blocked it.
 */
export type PermissionReason = 'rule' | 'mode' | 'classifier' | 'user' | 'hook' | 'other';

export interface PermissionDecision {
  toolUseId: string;
  tool: string;
  input: unknown;
  allowed: boolean;
  reason: PermissionReason;
  /** The sandbox stopped part of the command, for example a network request. */
  sandboxBlocked?: boolean;
}

export interface PermissionRule {
  behavior: 'allow' | 'deny' | 'ask';
  rule: string;
  /** Where the CLI found it, such as `projectSettings` or `flagSettings`. */
  source: string;
  /** The settings file that holds it; none for flags and managed policy. */
  file?: string;
}

export type RuleBehavior = PermissionRule['behavior'];

/** Settings files a rule can be saved in: all projects, the project in git, or only this user. */
export type RuleScope = 'user' | 'project' | 'local';

export interface RuleChange {
  action: 'add' | 'remove';
  behavior: RuleBehavior;
  rule: string;
  scope: RuleScope;
}

export type McpAction = 'reconnect' | 'disable' | 'enable';

export interface AgentInfo {
  /** What `@agent-<name>` and `subagent_type` use, such as `Explore` or `caveman:cavecrew-builder`. */
  name: string;
  description?: string;
  model?: string;
  /** Where it is defined; Fidget finds it by the documented folders, the CLI does not say. */
  source?: AgentSource;
  /** The definition file, for project and user agents. */
  file?: string;
}

export type AgentSource = 'project' | 'user' | 'plugin' | 'builtin';

/** `synced`: skills that come from the account on claude.ai. */
export type SkillSource = 'project' | 'user' | 'plugin' | 'synced' | 'builtin';

export interface SkillInfo {
  /** What `/name` and the `Skill` tool use, such as `caveman:caveman-commit`. */
  name: string;
  description?: string;
  source?: SkillSource;
  /** Size of the full skill once loaded. */
  tokens?: number;
  enabled?: boolean;
  /** `SKILL.md`, for project and user skills. */
  file?: string;
}

export type HookSource = 'project' | 'local' | 'user' | 'plugin' | 'flags' | 'other';

/** A configured hook, whether or not it has run. */
export interface HookConfig {
  event: string;
  /** Tool filter for tool events, such as `Bash` or `Edit|Write`; empty means all. */
  matcher: string;
  source: HookSource;
  plugin?: string;
  /** What runs: the command or the URL. */
  command: string;
  /** The settings file that holds it, to open in the editor. */
  file?: string;
}

export type McpServerStatus =
  'connected' | 'failed' | 'pending' | 'needs-auth' | 'disabled' | 'other';

export interface McpServer {
  name: string;
  status: McpServerStatus;
  error?: string;
}

export interface HookRun {
  id: string;
  /** `PreToolUse:Bash` and the like. */
  name: string;
  status: 'running' | 'success' | 'error';
  exitCode?: number;
  /** The end of stderr for a failed run, cut short. */
  message?: string;
}

export interface SettingsProblem {
  file: string;
  message: string;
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

export interface SavedArtifact {
  url: string;
  artifactId?: string;
  title: string;
  /** A new version of an existing page rather than a new page. */
  updated: boolean;
  /** Missing for a page started from a claude.ai type: it has no content yet. */
  version?: number;
  /** Known to be open only to the user; the CLI does not promise it for an update. */
  private: boolean;
  /** The local file it was made from. */
  file?: string;
}

export interface ListedArtifact {
  url: string;
  title: string;
  /** Unix time in milliseconds. */
  updatedAt: number;
}

/** One of the user's artifacts on claude.ai, whatever made it. */
export interface AccountArtifact extends ListedArtifact {
  artifactId?: string;
  /** What claude.ai calls it, such as "Docs" or "Design"; absent for a plain page. */
  kind?: string;
}

/** What the agent asks to do with an artifact. */
export interface ArtifactRequest {
  action: 'create' | 'update' | 'delete';
  title?: string;
  file?: string;
  /** The CLI's own words: they name anything unusual, such as a page that is public. */
  detail?: string;
}

export interface PermissionRequest {
  requestId: string;
  toolUseId?: string;
  tool: string;
  input: unknown;
  description?: string;
  /** Whether a lasting allow rule can be saved (D-020). */
  canAlwaysAllow: boolean;
  /** Cannot be undone: the answer needs a click, not a key, and "no" comes first. */
  dangerous?: boolean;
  artifact?: ArtifactRequest;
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
