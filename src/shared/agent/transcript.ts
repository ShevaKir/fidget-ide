import type { AgentEvent, SessionStatus } from './events';

export type TranscriptItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string }
  | { kind: 'error'; id: string; text: string };

export interface Transcript {
  items: TranscriptItem[];
  status: SessionStatus;
}

export const emptyTranscript: Transcript = { items: [], status: 'idle' };

export function addUserMessage(state: Transcript, id: string, text: string): Transcript {
  return { items: [...state.items, { kind: 'user', id, text }], status: 'running' };
}

function withAssistantText(
  items: TranscriptItem[],
  id: string,
  update: (text: string) => string,
): TranscriptItem[] {
  const found = items.some((item) => item.id === id);
  if (!found) return [...items, { kind: 'assistant', id, text: update('') }];
  return items.map((item) => (item.id === id ? { ...item, text: update(item.text) } : item));
}

function addError(state: Transcript, text: string): Transcript {
  const item: TranscriptItem = { kind: 'error', id: `error-${state.items.length}`, text };
  return { items: [...state.items, item], status: 'error' };
}

export function applyAgentEvent(state: Transcript, event: AgentEvent): Transcript {
  switch (event.type) {
    case 'session_started':
      return state;
    case 'assistant_delta':
      return {
        ...state,
        items: withAssistantText(state.items, event.messageId, (text) => text + event.text),
      };
    case 'assistant_text':
      // Deltas already built this text; the full copy only fills in when they were missing.
      return {
        ...state,
        items: withAssistantText(state.items, event.messageId, (text) => text || event.text),
      };
    case 'turn_finished':
      if (event.outcome === 'error') return addError(state, event.message ?? '');
      return { ...state, status: 'done' };
    case 'error':
      return addError(state, event.message);
  }
}
