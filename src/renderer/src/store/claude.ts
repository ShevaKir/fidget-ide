import { create } from 'zustand';
import type { ClaudeUpdate } from '../../../shared/claude-update';
import type { ClaudeInstall } from '../../../shared/ipc';

interface ClaudeState {
  /** Undefined until main answers; null when the CLI is not installed. */
  install: ClaudeInstall | null | undefined;
  /** Undefined while the check runs. */
  update: ClaudeUpdate | null | undefined;
  checking: boolean;
  /** Checks the version and the network again, skipping main's short cache. */
  recheck(): Promise<void>;
}

export const useClaude = create<ClaudeState>((set) => ({
  install: undefined,
  update: undefined,
  checking: false,
  recheck: async () => {
    set({ checking: true });
    try {
      const update = await window.fidget.getClaudeUpdate(true);
      const install = await window.fidget.getClaude();
      set({ update, install });
    } finally {
      set({ checking: false });
    }
  },
}));

let connected = false;

/** Once per window: a project window opening is when the update is checked (D-138). */
export function connectClaude(checkUpdate: boolean): void {
  if (connected) return;
  connected = true;
  window.fidget.onClaudeChanged(({ install, update }) => useClaude.setState({ install, update }));
  void window.fidget.getClaude().then((install) => useClaude.setState({ install }));
  if (checkUpdate) {
    void window.fidget
      .getClaudeUpdate()
      .catch(() => null)
      .then((update) => useClaude.setState({ update }));
  }
}
