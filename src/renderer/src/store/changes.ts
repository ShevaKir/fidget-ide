import { create } from 'zustand';
import type { ChangedFile, DiffHunk } from '../../../shared/files';
import { useTree } from './tree';

/** A tab with the review of one file: its hunks and what to do with them. */
export const CHANGES_TAB_PREFIX = 'changes:';

/** What the confirmation dialog asks about: a whole file or one hunk (D-113). */
export type PendingRevert = { path: string; hunk?: DiffHunk };

interface ChangesState {
  /** Null outside a git repository; undefined until the first answer. */
  files: ChangedFile[] | null | undefined;
  /** Hunks waiting for review, by path; loaded for files open in a changes tab. */
  hunks: Record<string, DiffHunk[]>;
  pendingRevert: PendingRevert | null;
  error: string | null;
  refresh(): Promise<void>;
  /** Loads the hunks of a file and keeps them fresh on later refreshes. */
  watch(path: string): void;
  askRevert(revert: PendingRevert | null): void;
  confirmRevert(): Promise<void>;
  clearError(): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

let generation = 0;

export const useChanges = create<ChangesState>((set, get) => {
  async function loadHunks(path: string): Promise<void> {
    try {
      const hunks = (await window.fidget.getPendingHunks(path)) ?? [];
      set((state) => ({ hunks: { ...state.hunks, [path]: hunks } }));
    } catch {
      set((state) => ({ hunks: { ...state.hunks, [path]: [] } }));
    }
  }

  async function attempt(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      set({ error: messageOf(error) });
    }
    await get().refresh();
  }

  return {
    files: undefined,
    hunks: {},
    pendingRevert: null,
    error: null,

    refresh: async () => {
      // Answers can come back out of order; only the newest one counts.
      const current = ++generation;
      const files = await window.fidget.listChanges().catch(() => null);
      if (current !== generation) return;
      set({ files });
      await Promise.all(Object.keys(get().hunks).map(loadHunks));
    },

    watch: (path) => void loadHunks(path),

    askRevert: (pendingRevert) => set({ pendingRevert }),

    confirmRevert: async () => {
      const revert = get().pendingRevert;
      set({ pendingRevert: null });
      if (!revert) return;
      await attempt(() =>
        revert.hunk
          ? window.fidget.revertHunk(revert.path, {
              header: revert.hunk.header,
              lines: revert.hunk.lines,
            })
          : window.fidget.revertFile(revert.path),
      );
      useTree.getState().refreshGit();
    },

    clearError: () => set({ error: null }),
  };
});

/**
 * Keeps the list in step with git. The tree already refreshes the status after the
 * agent's tools, file changes on screen and commits; the list follows each refresh.
 */
export function connectChanges(): () => void {
  void useChanges.getState().refresh();
  return useTree.subscribe((state, previous) => {
    if (state.git !== previous.git) void useChanges.getState().refresh();
  });
}
