import { create } from 'zustand';
import type { AgentEvent, PermissionMode, RequestResponse } from '../../../shared/agent/events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  resolveRequest,
  type Transcript,
} from '../../../shared/agent/transcript';

interface SessionState extends Transcript {
  model: string | null;
  send(text: string): void;
  interrupt(): void;
  respond(requestId: string, response: RequestResponse): void;
  setMode(mode: PermissionMode): void;
  setModel(model: string | null): void;
  receive(event: AgentEvent): void;
}

export const useSession = create<SessionState>((set, get) => ({
  ...emptyTranscript,
  model: null,

  send: (text) => {
    set((state) => addUserMessage(state, crypto.randomUUID(), text));
    const { mode, model } = get();
    window.fidget.sendToAgent(text, { mode, model }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      get().receive({ type: 'error', message });
    });
  },

  interrupt: () => window.fidget.interruptAgent(),

  respond: (requestId, response) => {
    set((state) => resolveRequest(state, requestId, response));
    window.fidget.respondToAgent(requestId, response);
  },

  setMode: (mode) => {
    set({ mode });
    window.fidget.setAgentMode(mode);
  },

  setModel: (model) => {
    set({ model });
    window.fidget.setAgentModel(model);
  },

  receive: (event) => set((state) => applyAgentEvent(state, event)),
}));
