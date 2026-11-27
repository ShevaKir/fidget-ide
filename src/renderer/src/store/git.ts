import { create } from 'zustand';
import type { InitOptions, RepositoryState } from '../../../shared/git';
import { useChanges } from './changes';
import { useTree } from './tree';

export type GitAction = 'push' | 'pull' | 'fetch' | 'init';

interface GitState {
  /** Undefined until the first answer. */
  state: RepositoryState | undefined;
  /** What runs now; the buttons wait for it. */
  running: GitAction | null;
  error: string | null;
  refresh(): Promise<void>;
  push(): Promise<void>;
  pull(): Promise<void>;
  fetch(): Promise<void>;
  /** The init form: kept while the window is closed, filled from the folder on first open. */
  form: InitForm | null;
  loadForm(): Promise<void>;
  setForm(form: Partial<InitForm>): void;
  /** True while the agent writes the `.gitignore` (D-121). */
  writingGitignore: boolean;
  writeGitignore(): Promise<void>;
  init(firstCommitMessage: string): Promise<void>;
  clearError(): void;
}

export interface InitForm {
  branch: string;
  gitignore: string;
  firstCommit: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

let generation = 0;

export const useGit = create<GitState>((set, get) => {
  async function run(action: GitAction, work: () => Promise<void>): Promise<void> {
    if (get().running) return;
    set({ running: action, error: null });
    try {
      await work();
    } catch (error) {
      set({ error: messageOf(error) });
    } finally {
      set({ running: null });
    }
    await get().refresh();
    // A pull brings new files and colors; a commit from init empties the Changes list.
    useTree.getState().refreshGit();
  }

  return {
    state: undefined,
    running: null,
    error: null,
    form: null,
    writingGitignore: false,

    refresh: async () => {
      const current = ++generation;
      const state = await window.fidget.getRepository().catch(() => undefined);
      if (current !== generation || !state) return;
      set({ state });
    },

    push: () => run('push', () => window.fidget.gitPush()),
    pull: () => run('pull', () => window.fidget.gitPull()),
    fetch: () => run('fetch', () => window.fidget.gitFetch()),

    loadForm: async () => {
      if (get().form) return;
      const defaults = await window.fidget.getInitDefaults();
      if (get().form) return;
      set({ form: { branch: defaults.branch, gitignore: defaults.gitignore, firstCommit: true } });
    },

    setForm: (patch) => {
      const form = get().form;
      if (form) set({ form: { ...form, ...patch } });
    },

    writeGitignore: async () => {
      if (get().writingGitignore) return;
      set({ writingGitignore: true, error: null });
      try {
        const gitignore = await window.fidget.suggestGitignore();
        get().setForm({ gitignore });
      } catch (error) {
        set({ error: messageOf(error) });
      } finally {
        set({ writingGitignore: false });
      }
    },

    init: async (firstCommitMessage) => {
      const form = get().form;
      if (!form) return;
      const options: InitOptions = {
        branch: form.branch,
        gitignore: form.gitignore,
        firstCommitMessage: form.firstCommit ? firstCommitMessage : null,
      };
      await run('init', async () => {
        await window.fidget.initRepository(options);
        set({ form: null });
      });
      // Listings learn which entries `.gitignore` dims; the Changes window gets its lists.
      const tree = useTree.getState();
      tree.changed(Object.keys(tree.children));
      await useChanges.getState().refresh();
    },

    clearError: () => set({ error: null }),
  };
});

/**
 * Keeps the window in step with git: the tree refreshes the status after the agent's tools,
 * file changes and commits, including those from a terminal.
 */
export function connectGit(): () => void {
  void useGit.getState().refresh();
  return useTree.subscribe((state, previous) => {
    if (state.git !== previous.git) void useGit.getState().refresh();
  });
}
