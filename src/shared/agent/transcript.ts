import type {
  AgentEvent,
  AgentInfo,
  RemoteControl,
  AgentTask,
  ContextUsage,
  HookConfig,
  HookRun,
  InstructionFile,
  McpServer,
  MemoryEntry,
  ModelSource,
  PermissionDecision,
  PermissionMode,
  PermissionRequest,
  PermissionRule,
  Question,
  RequestResponse,
  SavedArtifact,
  SessionStatus,
  SettingsProblem,
  SkillInfo,
} from './events';

export interface ToolItem {
  kind: 'tool';
  id: string;
  name: string;
  input: unknown;
  output: string | null;
  isError: boolean;
  /** Calls a subagent made, for an `Agent` or `Task` call. */
  children?: ToolItem[];
}

export type RequestState = 'pending' | 'allowed' | 'denied' | 'answered' | 'cancelled';

export interface PermissionItem extends PermissionRequest {
  kind: 'permission';
  id: string;
  state: RequestState;
}

export interface QuestionItem {
  kind: 'question';
  id: string;
  questions: Question[];
  state: RequestState;
}

/** One per artifact and turn: later versions of the same turn replace it. */
export interface ArtifactItem extends SavedArtifact {
  kind: 'artifact';
  id: string;
}

export type TranscriptItem =
  | { kind: 'user'; id: string; text: string; images?: string[] }
  | { kind: 'assistant'; id: string; text: string }
  | { kind: 'thinking'; id: string; text: string; durationMs?: number }
  | { kind: 'error'; id: string; text: string }
  | { kind: 'stopped'; id: string }
  | ArtifactItem
  /** Pending from the `/compact` message until the CLI reports the result. */
  | { kind: 'compacted'; id: string; pending?: boolean }
  | PermissionItem
  | QuestionItem
  | ToolItem;

export interface Transcript {
  items: TranscriptItem[];
  status: SessionStatus;
  /** True from sending a message until its turn ends. */
  turnActive: boolean;
  backgroundTasks: number;
  mode: PermissionMode;
  /** The model that actually answered; the init message can be wrong. */
  activeModel: string | null;
  modelSource: ModelSource | null;
  contextUsage: ContextUsage | null;
  costUsd: number | null;
  plan: string | null;
  tasks: AgentTask[];
  /** Null until the provider reports them. */
  instructions: InstructionFile[] | null;
  memory: MemoryEntry[] | null;
  /** An entry the agent saved that the user has not looked at yet. */
  savedMemory: MemoryEntry | null;
  /** Newest last, one per tool call. */
  decisions: PermissionDecision[];
  /** Null until the provider reports them. */
  rules: PermissionRule[] | null;
  mcpServers: McpServer[] | null;
  skills: SkillInfo[] | null;
  hooks: HookConfig[] | null;
  agents: AgentInfo[] | null;
  /** Newest last, the last few only. */
  hookRuns: HookRun[];
  sandbox: boolean | null;
  settingsErrors: SettingsProblem[];
  remote: RemoteControl;
}

export const emptyTranscript: Transcript = {
  items: [],
  status: 'idle',
  turnActive: false,
  backgroundTasks: 0,
  mode: 'manual',
  activeModel: null,
  modelSource: null,
  contextUsage: null,
  costUsd: null,
  plan: null,
  tasks: [],
  instructions: null,
  memory: null,
  savedMemory: null,
  decisions: [],
  rules: null,
  mcpServers: null,
  skills: null,
  hooks: null,
  agents: null,
  hookRuns: [],
  sandbox: null,
  settingsErrors: [],
  remote: { status: 'off' },
};

/**
 * The link comes in the answer, the connection in a separate event, in either order: a
 * late "connecting" with the link keeps "connected". Off and failed forget the link.
 */
function mergeRemote(previous: RemoteControl, next: RemoteControl): RemoteControl {
  if (next.status === 'off' || next.status === 'failed') return next;
  const status =
    next.status === 'connecting' && previous.status === 'connected' && next.url
      ? 'connected'
      : next.status;
  const url =
    next.url ??
    (previous.status === 'off' || previous.status === 'failed' ? undefined : previous.url);
  return url ? { status, url } : { status };
}

/** A subagent's calls live inside the call that started it; an unknown parent drops them. */
function updateParent(
  state: Transcript,
  parentId: string,
  change: (children: ToolItem[]) => ToolItem[],
): Transcript {
  const index = state.items.findLastIndex((item) => item.id === parentId);
  const parent = state.items[index];
  if (parent?.kind !== 'tool') return state;
  return {
    ...state,
    items: state.items.with(index, { ...parent, children: change(parent.children ?? []) }),
  };
}

/** `init` names agents without descriptions; an earlier `initialize` answer had them. */
export function mergeAgents(old: AgentInfo[] | null, next: AgentInfo[]): AgentInfo[] {
  return mergeByName(old, next);
}

/** The new list wins; fields only the old entry had stay. */
function mergeByName<T extends { name: string }>(old: T[] | null, next: T[]): T[] {
  return next.map((item) => ({ ...old?.find((entry) => entry.name === item.name), ...item }));
}

/** Enough to show what happened lately without growing for the whole session. */
export const HOOK_RUNS_KEPT = 50;

function upsert<T>(list: T[], item: T, same: (a: T, b: T) => boolean, limit?: number): T[] {
  const index = list.findIndex((old) => same(old, item));
  const next = index === -1 ? [...list, item] : list.with(index, item);
  return limit && next.length > limit ? next.slice(next.length - limit) : next;
}

export const COMPACT_COMMAND = '/compact';

export function isCompacting(items: TranscriptItem[]): boolean {
  return items.some((item) => item.kind === 'compacted' && item.pending);
}

export function addUserMessage(
  state: Transcript,
  id: string,
  text: string,
  images: string[] = [],
): Transcript {
  const item: TranscriptItem =
    images.length > 0 ? { kind: 'user', id, text, images } : { kind: 'user', id, text };
  const compacting: TranscriptItem[] =
    text.trim() === COMPACT_COMMAND
      ? [{ kind: 'compacted', id: `compacted-${id}`, pending: true }]
      : [];
  return {
    ...state,
    items: [...state.items, item, ...compacting],
    status: 'running',
    turnActive: true,
  };
}

function appendAssistantText(state: Transcript, id: string, update: (text: string) => string) {
  const index = state.items.findLastIndex((item) => item.id === id);
  const existing = state.items[index];
  if (existing?.kind !== 'assistant') {
    return {
      ...state,
      items: [...state.items, { kind: 'assistant' as const, id, text: update('') }],
    };
  }
  const items = state.items.slice();
  items[index] = { ...existing, text: update(existing.text) };
  return { ...state, items };
}

function isRequest(item: TranscriptItem): item is PermissionItem | QuestionItem {
  return item.kind === 'permission' || item.kind === 'question';
}

function hasPendingRequest(items: TranscriptItem[]): boolean {
  return items.some((item) => isRequest(item) && item.state === 'pending');
}

function withRequestState(
  state: Transcript,
  requestId: string,
  requestState: RequestState,
): Transcript {
  const items = state.items.map((item) =>
    isRequest(item) && item.id === requestId && item.state === 'pending'
      ? { ...item, state: requestState }
      : item,
  );
  const status = state.turnActive
    ? hasPendingRequest(items)
      ? 'waiting'
      : 'running'
    : state.status;
  return { ...state, items, status };
}

/** A finished turn cannot use an answer any more, and a compaction it did not report failed. */
function cancelPending(items: TranscriptItem[]): TranscriptItem[] {
  return items
    .filter((item) => !(item.kind === 'compacted' && item.pending))
    .map((item) =>
      isRequest(item) && item.state === 'pending' ? { ...item, state: 'cancelled' } : item,
    );
}

/** Tool calls that are stopped on a permission request. */
export function waitingToolIds(items: TranscriptItem[]): Set<string> {
  const ids = items.flatMap((item) =>
    item.kind === 'permission' && item.state === 'pending' && item.toolUseId
      ? [item.toolUseId]
      : [],
  );
  return new Set(ids);
}

export function resolveRequest(
  state: Transcript,
  requestId: string,
  response: RequestResponse,
): Transcript {
  const resolved: Record<RequestResponse['kind'], RequestState> = {
    allow: 'allowed',
    allowAlways: 'allowed',
    deny: 'denied',
    answer: 'answered',
  };
  return withRequestState(state, requestId, resolved[response.kind]);
}

/**
 * Ids are React keys of the stream, so a repeated one leaves stale rows on the screen.
 * One message can hold several thinking blocks, and the list can get shorter, so neither
 * the message id nor the length is unique by itself.
 */
function uniqueId(items: TranscriptItem[], base: string): string {
  let id = base;
  for (let copy = 2; items.some((item) => item.id === id); copy++) id = `${base}-${copy}`;
  return id;
}

function addError(state: Transcript, text: string): Transcript {
  const id = uniqueId(state.items, `error-${state.items.length}`);
  const item: TranscriptItem = { kind: 'error', id, text };
  return {
    ...state,
    items: [...cancelPending(state.items), item],
    status: 'error',
    turnActive: false,
  };
}

/** Subagents keep working after a turn ends, so "done" must wait for them (D-022). */
function settledStatus(state: Transcript): SessionStatus {
  if (state.status === 'error') return 'error';
  return state.backgroundTasks > 0 ? 'running' : 'done';
}

/** A page the agent keeps improving within one turn stays one card, moved to the end. */
function saveArtifact(state: Transcript, toolUseId: string, artifact: SavedArtifact): Transcript {
  const turnStart = state.items.findLastIndex((item) => item.kind === 'user');
  const index = state.items.findLastIndex(
    (item, position) =>
      position > turnStart && item.kind === 'artifact' && item.url === artifact.url,
  );
  const old = state.items[index];
  const item: ArtifactItem =
    old?.kind === 'artifact'
      ? { ...artifact, kind: 'artifact', id: old.id, updated: old.updated }
      : { ...artifact, kind: 'artifact', id: uniqueId(state.items, `artifact-${toolUseId}`) };
  return { ...state, items: [...state.items.filter((other) => other !== old), item] };
}

export function applyAgentEvent(state: Transcript, event: AgentEvent): Transcript {
  switch (event.type) {
    case 'session_started':
    case 'commands_changed':
    case 'rate_limits':
    case 'artifacts_listed':
    case 'artifact_deleted':
      // Main keeps the lists of artifacts; a card asks there whether its page still exists.
      return state;

    case 'artifact_saved':
      return saveArtifact(state, event.toolUseId, event.artifact);

    case 'assistant_delta':
      return appendAssistantText(state, event.messageId, (text) => text + event.text);

    case 'assistant_text':
      // Deltas already built this text; the full copy only fills in when they were missing.
      return appendAssistantText(state, event.messageId, (text) => text || event.text);

    case 'thinking': {
      const item: TranscriptItem = {
        kind: 'thinking',
        id: uniqueId(state.items, `thinking-${event.messageId}`),
        text: event.text,
        ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
      };
      return { ...state, items: [...state.items, item] };
    }

    case 'tool_call': {
      const item: ToolItem = {
        kind: 'tool',
        id: event.toolUseId,
        name: event.name,
        input: event.input,
        output: null,
        isError: false,
      };
      if (event.parentToolUseId) {
        return updateParent(state, event.parentToolUseId, (children) => [...children, item]);
      }
      return { ...state, items: [...state.items, item] };
    }

    case 'tool_result': {
      if (event.parentToolUseId) {
        return updateParent(state, event.parentToolUseId, (children) =>
          children.map((child) =>
            child.id === event.toolUseId
              ? { ...child, output: event.output, isError: event.isError }
              : child,
          ),
        );
      }
      const index = state.items.findLastIndex((item) => item.id === event.toolUseId);
      const existing = state.items[index];
      if (existing?.kind !== 'tool') return state;
      const items = state.items.slice();
      items[index] = { ...existing, output: event.output, isError: event.isError };
      return { ...state, items };
    }

    case 'permission_request': {
      const item: PermissionItem = {
        ...event.request,
        kind: 'permission',
        id: event.request.requestId,
        state: 'pending',
      };
      return { ...state, items: [...state.items, item], status: 'waiting' };
    }

    case 'question_request': {
      const item: QuestionItem = {
        kind: 'question',
        id: event.requestId,
        questions: event.questions,
        state: 'pending',
      };
      return { ...state, items: [...state.items, item], status: 'waiting' };
    }

    case 'request_cancelled':
      return withRequestState(state, event.requestId, 'cancelled');

    case 'mode_changed':
      return { ...state, mode: event.mode };

    case 'model_observed':
      return { ...state, activeModel: event.model };

    case 'model_source':
      return {
        ...state,
        modelSource: event.source,
        activeModel: event.model ?? state.activeModel,
      };

    case 'context_usage':
      return { ...state, contextUsage: event.usage };

    case 'context_compacted': {
      const index = state.items.findLastIndex((item) => item.kind === 'compacted' && item.pending);
      if (index !== -1) {
        const items = state.items.slice();
        items[index] = { kind: 'compacted', id: state.items[index]?.id ?? `compacted-${index}` };
        return { ...state, items };
      }
      const id = uniqueId(state.items, `compacted-${state.items.length}`);
      const item: TranscriptItem = { kind: 'compacted', id };
      return { ...state, items: [...state.items, item] };
    }

    case 'session_cost':
      return { ...state, costUsd: event.costUsd };

    case 'plan_changed':
      return { ...state, plan: event.plan };

    case 'agent_tasks_changed':
      return { ...state, tasks: event.tasks };

    case 'instructions_changed':
      return { ...state, instructions: event.files };

    case 'memory_changed': {
      // An entry deleted elsewhere must not stay on the card.
      const saved = state.savedMemory;
      const kept = saved && event.entries.find((entry) => entry.id === saved.id);
      return { ...state, memory: event.entries, savedMemory: kept ?? null };
    }

    case 'memory_saved':
      return { ...state, savedMemory: event.entry };

    case 'permission_decision':
      return {
        ...state,
        decisions: upsert(state.decisions, event.decision, (a, b) => a.toolUseId === b.toolUseId),
      };

    case 'permission_rules':
      return { ...state, rules: event.rules };

    case 'mcp_changed': {
      // `init` names the status without the error text that `mcp_status` gave earlier.
      const servers = event.servers.map((server) => {
        const old = state.mcpServers?.find((item) => item.name === server.name);
        return !server.error && old?.error && old.status === server.status
          ? { ...server, error: old.error }
          : server;
      });
      return { ...state, mcpServers: servers };
    }

    case 'skills_changed':
      // `init` names skills; the skills dialog has the rest and the full list.
      return {
        ...state,
        skills: event.skills.some((skill) => skill.source)
          ? mergeByName(state.skills, event.skills)
          : (state.skills ?? event.skills),
      };

    case 'hooks_changed':
      return { ...state, hooks: event.hooks };

    case 'agents_changed':
      return { ...state, agents: mergeAgents(state.agents, event.agents) };

    case 'remote_control':
      return { ...state, remote: mergeRemote(state.remote, event.remote) };

    case 'hook_run':
      return {
        ...state,
        hookRuns: upsert(state.hookRuns, event.run, (a, b) => a.id === b.id, HOOK_RUNS_KEPT),
      };

    case 'agent_settings':
      return { ...state, sandbox: event.sandbox, settingsErrors: event.errors };

    case 'tasks_changed': {
      const next = { ...state, backgroundTasks: event.count };
      return state.turnActive || state.status === 'idle'
        ? next
        : { ...next, status: settledStatus(next) };
    }

    case 'user_message':
      return addUserMessage(state, event.id, event.text);

    case 'turn_finished': {
      if (event.outcome === 'error') return addError(state, event.message ?? '');
      const finished = {
        ...state,
        items: cancelPending(state.items),
        status: 'running' as SessionStatus,
        turnActive: false,
      };
      if (event.outcome === 'success') return { ...finished, status: settledStatus(finished) };
      const id = uniqueId(state.items, `stopped-${state.items.length}`);
      const stopped: TranscriptItem = { kind: 'stopped', id };
      return {
        ...finished,
        items: [...finished.items, stopped],
        status: settledStatus(finished),
      };
    }

    case 'error':
      return addError(state, event.message);
  }
}
