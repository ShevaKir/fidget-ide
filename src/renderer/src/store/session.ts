import { create } from 'zustand';
import type { PermissionMode, RequestResponse } from '../../../shared/agent/events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  resolveRequest,
  type Transcript,
} from '../../../shared/agent/transcript';
import type { SessionEvent, SessionSummary } from '../../../shared/ipc';

const MAX_TITLE_LENGTH = 80;

export interface Session extends Transcript {
  id: string;
  title: string | null;
  model: string | null;
  draft: string;
  /** Opened from history, so the first message resumes it. */
  resume: boolean;
}

interface SessionsState {
  sessions: Record<string, Session>;
  history: SessionSummary[];
  create(): string;
  discardIfEmpty(id: string): void;
  open(summary: SessionSummary): Promise<void>;
  refreshHistory(): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  close(id: string): void;
  deleteFromHistory(id: string): Promise<void>;
  nextWaiting(currentId: string): string | undefined;
  setDraft(id: string, draft: string): void;
  send(id: string, text: string): void;
  interrupt(id: string): void;
  respond(id: string, requestId: string, response: RequestResponse): void;
  setMode(id: string, mode: PermissionMode): void;
  setModel(id: string, model: string | null): void;
  receive(event: SessionEvent): void;
}

function newSession(id: string, transcript: Transcript = emptyTranscript): Session {
  return { ...transcript, id, title: null, model: null, draft: '', resume: false };
}

function without(sessions: Record<string, Session>, id: string): Record<string, Session> {
  return Object.fromEntries(Object.entries(sessions).filter(([key]) => key !== id));
}

export const useSessions = create<SessionsState>((set, get) => {
  function update(id: string, change: (session: Session) => Session) {
    set((state) => {
      const session = state.sessions[id];
      return session ? { sessions: { ...state.sessions, [id]: change(session) } } : state;
    });
  }

  return {
    sessions: {},
    history: [],

    create: () => {
      const id = crypto.randomUUID();
      set((state) => ({ sessions: { ...state.sessions, [id]: newSession(id) } }));
      return id;
    },

    discardIfEmpty: (id) => {
      set((state) => {
        if (state.sessions[id]?.items.length !== 0) return state;
        return { sessions: without(state.sessions, id) };
      });
    },

    open: async (summary) => {
      if (get().sessions[summary.id]) return;
      const transcript = await window.fidget.loadSession(summary.id);
      const session = {
        ...newSession(summary.id, transcript),
        title: summary.title,
        resume: true,
      };
      set((state) => ({ sessions: { ...state.sessions, [summary.id]: session } }));
    },

    refreshHistory: async () => {
      set({ history: await window.fidget.listSessions() });
    },

    rename: async (id, title) => {
      update(id, (session) => ({ ...session, title }));
      set((state) => ({
        history: state.history.map((item) => (item.id === id ? { ...item, title } : item)),
      }));
      await window.fidget.renameSession(id, title);
    },

    close: (id) => {
      window.fidget.closeSession(id);
      set((state) => {
        return { sessions: without(state.sessions, id) };
      });
      void get().refreshHistory();
    },

    deleteFromHistory: async (id) => {
      await window.fidget.deleteSession(id);
      set((state) => ({ history: state.history.filter((item) => item.id !== id) }));
    },

    nextWaiting: (currentId) => {
      const waiting = Object.values(get().sessions)
        .filter((session) => session.status === 'waiting')
        .map((session) => session.id);
      const index = waiting.indexOf(currentId);
      return waiting[(index + 1) % waiting.length];
    },

    setDraft: (id, draft) => update(id, (session) => ({ ...session, draft })),

    send: (id, text) => {
      update(id, (session) => ({
        ...session,
        ...addUserMessage(session, crypto.randomUUID(), text),
        title: session.title ?? text.slice(0, MAX_TITLE_LENGTH),
      }));
      const session = get().sessions[id];
      if (!session) return;
      const { mode, model, resume } = session;
      window.fidget.sendToAgent(id, text, { mode, model, resume }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        get().receive({ sessionId: id, event: { type: 'error', message } });
      });
      update(id, (current) => ({ ...current, resume: false }));
    },

    interrupt: (id) => window.fidget.interruptAgent(id),

    respond: (id, requestId, response) => {
      update(id, (session) => ({ ...session, ...resolveRequest(session, requestId, response) }));
      window.fidget.respondToAgent(id, requestId, response);
    },

    setMode: (id, mode) => {
      update(id, (session) => ({ ...session, mode }));
      window.fidget.setAgentMode(id, mode);
    },

    setModel: (id, model) => {
      update(id, (session) => ({ ...session, model }));
      window.fidget.setAgentModel(id, model);
    },

    receive: ({ sessionId, event }) => {
      update(sessionId, (session) => ({ ...session, ...applyAgentEvent(session, event) }));
    },
  };
});

/** How many sessions are stopped on a question to the user. */
export function selectWaitingCount(state: SessionsState): number {
  return Object.values(state.sessions).filter((session) => session.status === 'waiting').length;
}
