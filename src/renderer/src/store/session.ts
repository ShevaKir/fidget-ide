import { create } from 'zustand';
import type { AgentInfo, PermissionMode, RequestResponse } from '../../../shared/agent/events';
import { problemKey, sessionProblems } from '../../../shared/agent/permissions';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  resolveRequest,
  type Transcript,
} from '../../../shared/agent/transcript';
import type {
  ExternalSession,
  ImageAttachment,
  SessionEvent,
  SessionSummary,
} from '../../../shared/ipc';

const MAX_TITLE_LENGTH = 80;

export interface Session extends Transcript {
  id: string;
  title: string | null;
  /** The session this one started over from, for the link at the top of an empty stream. */
  clearedFrom?: { id: string; title: string | null };
  model: string | null;
  draft: string;
  draftImages: ImageAttachment[];
  /** Prompts waiting for the current turn to end. */
  queue: string[];
  /** Sent into the running turn; each leaves when the CLI reports the agent got it. */
  sentNow: { id: string; text: string }[];
  /** Opened from history, so the first message resumes it. */
  resume: boolean;
  /** Keys of problems the user closed in the overview. */
  dismissedProblems: string[];
}

interface SessionsState {
  sessions: Record<string, Session>;
  history: SessionSummary[];
  /** Sessions of this project running outside Fidget IDE, by id. Sending to them is blocked. */
  external: Record<string, ExternalSession>;
  /** From any session of this window, so a new session can complete commands too. */
  knownCommands: string[];
  /** Subagents the CLI offers in this folder, for `@agent-` in the prompt. */
  knownAgents: AgentInfo[];
  /** Newest first. */
  promptHistory: string[];
  /** The mode last chosen in this project: new and reopened sessions start with it. */
  defaultMode: PermissionMode;
  /** Reads the project's mode; sessions that have not sent anything yet take it. */
  loadDefaultMode(): Promise<void>;
  create(): string;
  /**
   * A fresh session with the same mode and model; the old one stays in history.
   * The CLI's own `/clear` switches to a new session id behind the app's back.
   */
  clear(id: string): string | null;
  discardIfEmpty(id: string): void;
  open(summary: SessionSummary): Promise<void>;
  refreshHistory(): Promise<void>;
  /** Rereads which sessions run outside; one that ended there is reloaded from its history. */
  refreshExternal(): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  close(id: string): void;
  deleteFromHistory(id: string): Promise<void>;
  nextWaiting(currentId: string): string | undefined;
  setDraft(id: string, draft: string): void;
  /** The session whose prompt takes the focus as soon as it is on screen. */
  focusPrompt: string | null;
  /** Adds text to the end of the draft and moves the focus there. */
  addToDraft(id: string, text: string): void;
  addDraftImage(id: string, image: ImageAttachment): void;
  removeDraftImage(id: string, index: number): void;
  /** Sends the draft, or queues its text while a turn is running. */
  submit(id: string): void;
  editQueued(id: string, index: number): void;
  removeQueued(id: string, index: number): void;
  /** Hands a queued prompt to the running turn instead of waiting for it to end. */
  sendQueuedNow(id: string, index: number): void;
  send(id: string, text: string, images?: ImageAttachment[]): void;
  /**
   * A message from outside the prompt, such as the Changes window: sent now, or queued
   * while a turn runs. False when the session cannot take it.
   */
  ask(id: string, text: string): boolean;
  interrupt(id: string): void;
  /** Remote Control on or off; turning it on starts a session that has not started yet. */
  setRemoteControl(id: string, enabled: boolean): Promise<void>;
  respond(id: string, requestId: string, response: RequestResponse): void;
  /** Remembered for the project and applied to every open session of this window. */
  setMode(id: string, mode: PermissionMode): void;
  setModel(id: string, model: string | null): void;
  receive(event: SessionEvent): void;
  /** Hides the card of a memory entry the agent saved; the entry stays. */
  keepSavedMemory(id: string): void;
  /** Hides problems in the overview; what caused them stays as it is. */
  dismissProblems(id: string, keys: string[]): void;
  /** Removes the entry from disk and from every session of this window. */
  deleteMemory(path: string): Promise<void>;
  remember(id: string, text: string): Promise<void>;
}

function newSession(id: string, transcript: Transcript = emptyTranscript): Session {
  return {
    ...transcript,
    id,
    title: null,
    model: null,
    draft: '',
    draftImages: [],
    queue: [],
    sentNow: [],
    resume: false,
    dismissedProblems: [],
  };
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
    external: {},
    knownCommands: [],
    knownAgents: [],
    focusPrompt: null,
    promptHistory: [],
    defaultMode: 'manual',

    loadDefaultMode: async () => {
      const mode = await window.fidget.getAgentMode();
      set((state) => ({
        defaultMode: mode,
        sessions: Object.fromEntries(
          Object.entries(state.sessions).map(([key, session]) => [
            key,
            session.items.length === 0 && !session.resume ? { ...session, mode } : session,
          ]),
        ),
      }));
    },

    create: () => {
      const id = crypto.randomUUID();
      const session = { ...newSession(id), mode: get().defaultMode };
      set((state) => ({ sessions: { ...state.sessions, [id]: session } }));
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
        // The process starts again with `--permission-mode`, so the project's choice holds.
        mode: get().defaultMode,
        resume: true,
        costUsd: summary.costUsd ?? null,
      };
      set((state) => ({ sessions: { ...state.sessions, [summary.id]: session } }));
    },

    refreshHistory: async () => {
      set({ history: await window.fidget.listSessions() });
    },

    refreshExternal: async () => {
      const list = await window.fidget.listExternalSessions();
      const before = get().external;
      const external = Object.fromEntries(list.map((session) => [session.sessionId, session]));
      const ended = Object.keys(before).filter((id) => !external[id]);
      const changed =
        ended.length > 0 ||
        list.some((session) => before[session.sessionId]?.busy !== session.busy);
      if (!changed) return;
      set({ external });
      void get().refreshHistory();

      // The terminal added to the conversation; a tab that has not sent anything shows it.
      for (const id of ended) {
        if (!get().sessions[id]?.resume) continue;
        const transcript = await window.fidget.loadSession(id).catch(() => null);
        if (transcript) update(id, (session) => ({ ...session, items: transcript.items }));
      }
    },

    rename: async (id, title) => {
      update(id, (session) => ({ ...session, title }));
      set((state) => ({
        history: state.history.map((item) => (item.id === id ? { ...item, title } : item)),
      }));
      await window.fidget.renameSession(id, title);
    },

    clear: (id) => {
      const old = get().sessions[id];
      if (!old || old.turnActive) return null;
      const next = crypto.randomUUID();
      set((state) => ({
        sessions: {
          ...state.sessions,
          [next]: {
            ...newSession(next),
            mode: old.mode,
            model: old.model,
            clearedFrom: { id, title: old.title },
          },
        },
      }));
      get().close(id);
      return next;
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
    addToDraft: (id, text) => {
      update(id, (session) => {
        const gap = session.draft === '' || /\s$/.test(session.draft) ? '' : ' ';
        return { ...session, draft: `${session.draft}${gap}${text} ` };
      });
      set({ focusPrompt: id });
    },

    addDraftImage: (id, image) =>
      update(id, (session) => ({ ...session, draftImages: [...session.draftImages, image] })),

    removeDraftImage: (id, index) =>
      update(id, (session) => ({
        ...session,
        draftImages: session.draftImages.filter((_, item) => item !== index),
      })),

    submit: (id) => {
      const session = get().sessions[id];
      if (!session || get().external[id]) return;
      const text = session.draft.trim();
      if (!text && session.draftImages.length === 0) return;

      if (session.turnActive && session.draftImages.length === 0) {
        update(id, (current) => ({ ...current, draft: '', queue: [...current.queue, text] }));
      } else if (!session.turnActive) {
        const images = session.draftImages;
        update(id, (current) => ({ ...current, draft: '', draftImages: [] }));
        get().send(id, text, images);
      }
      if (text) {
        set((state) => ({
          promptHistory: [text, ...state.promptHistory.filter((item) => item !== text)],
        }));
      }
    },

    editQueued: (id, index) =>
      update(id, (session) => ({
        ...session,
        draft: session.queue[index] ?? session.draft,
        queue: session.queue.filter((_, item) => item !== index),
      })),

    removeQueued: (id, index) =>
      update(id, (session) => ({
        ...session,
        queue: session.queue.filter((_, item) => item !== index),
      })),

    sendQueuedNow: (id, index) => {
      const session = get().sessions[id];
      const text = session?.queue[index];
      if (!session || text === undefined) return;
      const rest = session.queue.filter((_, item) => item !== index);
      if (!session.turnActive) {
        update(id, (current) => ({ ...current, queue: rest }));
        get().send(id, text);
        return;
      }
      const messageId = crypto.randomUUID();
      update(id, (current) => ({
        ...current,
        queue: rest,
        sentNow: [...current.sentNow, { id: messageId, text }],
      }));
      window.fidget.sendNowToAgent(id, messageId, text).catch(() => {
        // The process is gone: the prompt goes back to the front of the queue.
        update(id, (current) => ({
          ...current,
          queue: [text, ...current.queue],
          sentNow: current.sentNow.filter((item) => item.id !== messageId),
        }));
      });
    },

    setRemoteControl: async (id, enabled) => {
      const session = get().sessions[id];
      if (!session) return;
      const { mode, model, resume } = session;
      if (enabled) {
        get().receive({
          sessionId: id,
          event: { type: 'remote_control', remote: { status: 'connecting' } },
        });
      }
      try {
        await window.fidget.setRemoteControl(id, enabled, { mode, model, resume });
        // A process it started has resumed the conversation already.
        if (enabled) update(id, (current) => ({ ...current, resume: false }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        get().receive({
          sessionId: id,
          event: { type: 'remote_control', remote: { status: 'failed', error: message } },
        });
      }
    },
    send: (id, text, images = []) => {
      const urls = images.map((image) => `data:${image.mediaType};base64,${image.data}`);
      update(id, (session) => ({
        ...session,
        ...addUserMessage(session, crypto.randomUUID(), text, urls),
        title: session.title ?? (text.slice(0, MAX_TITLE_LENGTH) || null),
      }));
      const session = get().sessions[id];
      if (!session) return;
      const { mode, model, resume } = session;
      window.fidget
        .sendToAgent(id, text, images, { mode, model, resume })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          get().receive({ sessionId: id, event: { type: 'error', message } });
        });
      update(id, (current) => ({ ...current, resume: false }));
    },

    ask: (id, text) => {
      const session = get().sessions[id];
      if (!session || get().external[id]) return false;
      if (session.turnActive) {
        update(id, (current) => ({ ...current, queue: [...current.queue, text] }));
      } else {
        get().send(id, text);
      }
      return true;
    },

    interrupt: (id) => window.fidget.interruptAgent(id),

    respond: (id, requestId, response) => {
      update(id, (session) => ({ ...session, ...resolveRequest(session, requestId, response) }));
      window.fidget.respondToAgent(id, requestId, response);
    },

    setMode: (id, mode) => {
      const { sessions, external } = get();
      // The chosen session first: main saves the project's mode from each call.
      const ids = [id, ...Object.keys(sessions).filter((key) => key !== id && !external[key])];
      set((state) => ({
        defaultMode: mode,
        sessions: Object.fromEntries(
          Object.entries(state.sessions).map(([key, session]) => [
            key,
            ids.includes(key) ? { ...session, mode } : session,
          ]),
        ),
      }));
      for (const key of ids) {
        if (sessions[key]?.mode !== mode || key === id) window.fidget.setAgentMode(key, mode);
      }
    },

    setModel: (id, model) => {
      update(id, (session) => ({ ...session, model }));
      window.fidget.setAgentModel(id, model);
    },

    keepSavedMemory: (id) => update(id, (session) => ({ ...session, savedMemory: null })),

    dismissProblems: (id, keys) =>
      update(id, (session) => ({
        ...session,
        dismissedProblems: [...new Set([...session.dismissedProblems, ...keys])],
      })),

    deleteMemory: async (path) => {
      await window.fidget.deleteMemory(path);
      set((state) => ({
        sessions: Object.fromEntries(
          Object.entries(state.sessions).map(([key, session]) => [
            key,
            {
              ...session,
              memory: session.memory?.filter((entry) => entry.path !== path) ?? null,
              savedMemory: session.savedMemory?.path === path ? null : session.savedMemory,
            },
          ]),
        ),
      }));
    },

    remember: (id, text) => window.fidget.remember(id, text),

    receive: ({ sessionId, event }) => {
      if (event.type === 'session_started' || event.type === 'commands_changed') {
        if (event.commands.length > 0) set({ knownCommands: event.commands });
      }
      update(sessionId, (session) => ({ ...session, ...applyAgentEvent(session, event) }));
      // A closed problem that went away and came back is a new one: it shows again.
      if (event.type === 'mcp_changed' || event.type === 'agent_settings') {
        update(sessionId, (current) => {
          if (current.dismissedProblems.length === 0) return current;
          const present = new Set(sessionProblems(current).map(problemKey));
          return {
            ...current,
            dismissedProblems: current.dismissedProblems.filter((key) => present.has(key)),
          };
        });
      }
      if (event.type === 'user_message') {
        update(sessionId, (current) => ({
          ...current,
          sentNow: current.sentNow.filter((item) => item.id !== event.id),
        }));
      }
      // A dead process never delivers them: they go back to the queue to be sent again.
      if (event.type === 'error') {
        update(sessionId, (current) =>
          current.sentNow.length === 0
            ? current
            : {
                ...current,
                queue: [...current.sentNow.map((item) => item.text), ...current.queue],
                sentNow: [],
              },
        );
      }
      if (event.type === 'agents_changed') {
        const agents = get().sessions[sessionId]?.agents;
        if (agents && agents.length > 0) set({ knownAgents: agents });
      }

      // A failed turn holds the queue, so tasks do not run on top of a broken state.
      // A message sent during the turn that ended before reading it starts the next turn itself.
      const session = get().sessions[sessionId];
      const next = session?.queue[0];
      if (
        event.type === 'turn_finished' &&
        session?.status !== 'error' &&
        session?.sentNow.length === 0 &&
        next !== undefined
      ) {
        update(sessionId, (current) => ({ ...current, queue: current.queue.slice(1) }));
        get().send(sessionId, next);
      }
    },
  };
});

/** How many sessions are stopped on a question to the user. */
export function selectWaitingCount(state: SessionsState): number {
  return Object.values(state.sessions).filter((session) => session.status === 'waiting').length;
}
