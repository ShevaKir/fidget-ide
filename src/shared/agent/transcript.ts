import type { AgentEvent, SessionStatus } from './events';

export interface ToolItem {
  kind: 'tool';
  id: string;
  name: string;
  input: unknown;
  output: string | null;
  isError: boolean;
}

export type TranscriptItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string }
  | { kind: 'thinking'; id: string; text: string; durationMs?: number }
  | { kind: 'error'; id: string; text: string }
  | { kind: 'stopped'; id: string }
  | ToolItem;

export interface Transcript {
  items: TranscriptItem[];
  status: SessionStatus;
  /** True from sending a message until its turn ends. */
  turnActive: boolean;
  backgroundTasks: number;
}

export const emptyTranscript: Transcript = {
  items: [],
  status: 'idle',
  turnActive: false,
  backgroundTasks: 0,
};

export function addUserMessage(state: Transcript, id: string, text: string): Transcript {
  return {
    ...state,
    items: [...state.items, { kind: 'user', id, text }],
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

function addError(state: Transcript, text: string): Transcript {
  const item: TranscriptItem = { kind: 'error', id: `error-${state.items.length}`, text };
  return { ...state, items: [...state.items, item], status: 'error', turnActive: false };
}

/** Subagents keep working after a turn ends, so "done" must wait for them (D-022). */
function settledStatus(state: Transcript): SessionStatus {
  if (state.status === 'error') return 'error';
  return state.backgroundTasks > 0 ? 'running' : 'done';
}

export function applyAgentEvent(state: Transcript, event: AgentEvent): Transcript {
  switch (event.type) {
    case 'session_started':
      return state;

    case 'assistant_delta':
      return appendAssistantText(state, event.messageId, (text) => text + event.text);

    case 'assistant_text':
      // Deltas already built this text; the full copy only fills in when they were missing.
      return appendAssistantText(state, event.messageId, (text) => text || event.text);

    case 'thinking': {
      const item: TranscriptItem = {
        kind: 'thinking',
        id: `thinking-${event.messageId}`,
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
      return { ...state, items: [...state.items, item] };
    }

    case 'tool_result': {
      const index = state.items.findLastIndex((item) => item.id === event.toolUseId);
      const existing = state.items[index];
      if (existing?.kind !== 'tool') return state;
      const items = state.items.slice();
      items[index] = { ...existing, output: event.output, isError: event.isError };
      return { ...state, items };
    }

    case 'tasks_changed': {
      const next = { ...state, backgroundTasks: event.count };
      return state.turnActive || state.status === 'idle'
        ? next
        : { ...next, status: settledStatus(next) };
    }

    case 'turn_finished': {
      if (event.outcome === 'error') return addError(state, event.message ?? '');
      const finished = { ...state, status: 'running' as SessionStatus, turnActive: false };
      if (event.outcome === 'success') return { ...finished, status: settledStatus(finished) };
      const stopped: TranscriptItem = { kind: 'stopped', id: `stopped-${state.items.length}` };
      return {
        ...finished,
        items: [...state.items, stopped],
        status: settledStatus(finished),
      };
    }

    case 'error':
      return addError(state, event.message);
  }
}
