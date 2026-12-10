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
  /** The ticks of the window: into the git index or out of it (D-117). */
  setStaged(paths: string[], staged: boolean): Promise<void>;
  /** The commit message being written; kept while the window is closed. */
  message: string;
  setMessage(message: string): void;
  /** Commits the index with the message, which empties on success. */
  commit(): Promise<void>;
  /** True while the agent writes the message. */
  writingMessage: boolean;
  /** Fills the message field with one the agent wrote from the diff (D-117). */
  writeMessage(): Promise<void>;
  clearError(): void;
  /** Collapsed lists of the window: `staged`, `pending` or `side:kind` (D-159). */
  collapsed: Record<string, boolean>;
  toggleCollapsed(key: string): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

/** A file moved wholly into the index or out of it, until git answers. */
function moved(file: ChangedFile, staged: boolean): ChangedFile {
  const all = { added: file.added, removed: file.removed };
  const none = { added: 0, removed: 0 };
  return {
    ...file,
    staged,
    pending: !staged,
    stagedCounts: staged ? all : none,
    pendingCounts: staged ? none : all,
  };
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
    message: '',
    writingMessage: false,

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

    setStaged: async (paths, staged) => {
      // The tick moves at once; the refresh after git brings the real state.
      const changed = new Set(paths);
      set((state) => ({
        files: state.files?.map((file) => (changed.has(file.path) ? moved(file, staged) : file)),
      }));
      await attempt(() =>
        staged ? window.fidget.stageFiles(paths) : window.fidget.unstageFiles(paths),
      );
      useTree.getState().refreshGit();
    },

    setMessage: (message) => set({ message }),

    writeMessage: async () => {
      if (get().writingMessage) return;
      set({ writingMessage: true });
      try {
        const message = await window.fidget.generateCommitMessage();
        set({ message });
      } catch (error) {
        set({ error: messageOf(error) });
      } finally {
        set({ writingMessage: false });
      }
    },

    commit: async () => {
      await attempt(async () => {
        await window.fidget.commitStaged(get().message);
        set({ message: '' });
      });
      useTree.getState().refreshGit();
    },

    clearError: () => set({ error: null }),
    collapsed: {},
    toggleCollapsed: (key) =>
      set((state) => ({ collapsed: { ...state.collapsed, [key]: !state.collapsed[key] } })),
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
