import { create } from 'zustand';
import type { AgentEvent } from '../../../shared/agent/events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  type Transcript,
} from '../../../shared/agent/transcript';

interface SessionState extends Transcript {
  send(text: string): void;
  interrupt(): void;
  receive(event: AgentEvent): void;
}

export const useSession = create<SessionState>((set, get) => ({
  ...emptyTranscript,

  send: (text) => {
    set((state) => addUserMessage(state, crypto.randomUUID(), text));
    window.fidget.sendToAgent(text).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      get().receive({ type: 'error', message });
    });
  },

  interrupt: () => window.fidget.interruptAgent(),

  receive: (event) => set((state) => applyAgentEvent(state, event)),
}));
