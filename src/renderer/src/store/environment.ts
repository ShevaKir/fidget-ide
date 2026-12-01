import { create } from 'zustand';
import type { EnvironmentState } from '../../../shared/environment';

interface EnvironmentStore {
  /** Null until the first check answers. */
  state: EnvironmentState | null;
  checking: boolean;
  refresh(): Promise<void>;
}

let connected = false;

/** The environment section (0.4.1): checked when shown, again after an install or a sign-in. */
export const useEnvironment = create<EnvironmentStore>((set) => ({
  state: null,
  checking: false,
  refresh: async () => {
    if (!connected) {
      connected = true;
      window.fidget.onEnvironmentChanged(() => void useEnvironment.getState().refresh());
    }
    set({ checking: true });
    try {
      set({ state: await window.fidget.getEnvironment() });
    } finally {
      set({ checking: false });
    }
  },
}));
