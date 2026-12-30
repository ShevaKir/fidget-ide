import { create } from 'zustand';
import type { GitStatus, TreeEntry } from '../../../shared/files';
import { useLayout } from './layout';

/** Project files open read-only in the center; the id carries the path (D-105). */
export const VIEW_TAB_PREFIX = 'view:';

const GIT_REFRESH_MS = 400;
/** Folders one "expand all" may open; main watches each of them. */
const MAX_EXPAND_ALL = 300;

export type TreeEditing =
  { kind: 'create'; folder: string; entry: TreeEntry['kind'] } | { kind: 'rename'; path: string };

export type ViewMode = 'preview' | 'source' | 'diff';

interface TreeState {
  /** Folder listings by path, `''` for the project folder. Missing until expanded. */
  children: Record<string, TreeEntry[]>;
  expanded: Record<string, true>;
  git: GitStatus | null;
  selected: string | null;
  /** A path copied in the tree, waiting to be pasted into a folder. */
  copied: string | null;
  editing: TreeEditing | null;
  /** Asked before moving to the trash. */
  pendingDelete: TreeEntry | null;
  error: string | null;
  /** What each file view shows; a file without an entry shows its preview (D-173). */
  viewModes: Record<string, ViewMode>;
  /** File views that show their diff now; their tab shows it too. */
  diffShown: Record<string, boolean>;
  /** Grows with every find request; the open file view takes it (Cmd/Ctrl+F). */
  findRequest: number;
  loadFolder(path: string): Promise<void>;
  toggle(path: string): void;
  /**
   * Expands a folder and every folder inside it, except ignored ones such as
   * `node_modules`, up to a limit, so a large repository does not flood the tree.
   */
  expandAll(path: string): Promise<void>;
  /** Collapses a folder and everything inside it; `''` collapses the whole tree. */
  collapseAll(path: string): void;
  /** Expands every folder above a path, so it shows in the tree. */
  reveal(path: string): Promise<void>;
  select(path: string | null): void;
  setViewMode(path: string, mode: ViewMode): void;
  refreshGit(): void;
  /** Reloads changed folders that are on screen; the watcher reports them. */
  changed(paths: string[]): void;
  /** Reloads every loaded folder and the git status: for changes the watcher missed. */
  refresh(): Promise<void>;
  setEditing(editing: TreeEditing | null): void;
  commitEditing(name: string): Promise<void>;
  setCopied(path: string | null): void;
  paste(folder: string): Promise<void>;
  askDelete(entry: TreeEntry | null): void;
  confirmDelete(): Promise<void>;
  clearError(): void;
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([item]) => item !== key));
}

function parentOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

let gitTimer: ReturnType<typeof setTimeout> | undefined;
/** Latest listing request per folder: an older answer that arrives later is dropped. */
const loadTokens = new Map<string, number>();
let nextLoadToken = 0;

export const useTree = create<TreeState>((set, get) => {
  /** Not loaded yet, or loaded while collapsed and so not watched since. */
  function isStale(folder: string): boolean {
    const { children, expanded } = get();
    return !children[folder] || (folder !== '' && !expanded[folder]);
  }

  async function attempt(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      set({ error: messageOf(error) });
    }
  }

  return {
    children: {},
    expanded: {},
    git: null,
    selected: null,
    copied: null,
    editing: null,
    pendingDelete: null,
    error: null,
    viewModes: {},
    diffShown: {},
    findRequest: 0,

    loadFolder: async (path) => {
      nextLoadToken += 1;
      const token = nextLoadToken;
      loadTokens.set(path, token);
      try {
        const entries = await window.fidget.listFolder(path);
        if (loadTokens.get(path) !== token) return;
        set((state) => ({ children: { ...state.children, [path]: entries } }));
      } catch {
        if (loadTokens.get(path) !== token) return;
        // The folder is gone: drop it, its parent's listing no longer shows it either.
        set((state) => ({
          children: omit(state.children, path),
          expanded: omit(state.expanded, path),
        }));
      }
    },

    toggle: (path) => {
      const { expanded } = get();
      if (expanded[path]) {
        set({ expanded: omit(expanded, path) });
        return;
      }
      set({ expanded: { ...expanded, [path]: true } });
      // A collapsed folder is not watched, so its cached listing may be stale: show it at
      // once and read the folder again.
      void get().loadFolder(path);
    },

    expandAll: async (path) => {
      const opened: string[] = [];
      const queue = [path];
      while (queue.length > 0 && opened.length < MAX_EXPAND_ALL) {
        const folder = queue.shift() ?? '';
        if (isStale(folder)) await get().loadFolder(folder);
        if (folder !== '') opened.push(folder);
        for (const entry of get().children[folder] ?? []) {
          if (entry.kind === 'folder' && !entry.ignored) queue.push(entry.path);
        }
      }
      set((state) => ({
        expanded: { ...state.expanded, ...Object.fromEntries(opened.map((item) => [item, true])) },
      }));
    },

    collapseAll: (path) => {
      const inside = (item: string) => path === '' || item === path || item.startsWith(`${path}/`);
      set((state) => ({
        expanded: Object.fromEntries(
          Object.entries(state.expanded).filter(([item]) => !inside(item)),
        ),
      }));
    },

    reveal: async (path) => {
      const parts = path.split('/').slice(0, -1);
      const expanded = { ...get().expanded };
      for (let index = 1; index <= parts.length; index += 1) {
        const folder = parts.slice(0, index).join('/');
        if (isStale(folder)) await get().loadFolder(folder);
        expanded[folder] = true;
      }
      set({ expanded, selected: path });
    },

    select: (path) => set({ selected: path }),
    setViewMode: (path, mode) =>
      set((state) => ({ viewModes: { ...state.viewModes, [path]: mode } })),

    refreshGit: () => {
      clearTimeout(gitTimer);
      gitTimer = setTimeout(() => {
        void window.fidget.getGitStatus().then((git) => set({ git }));
      }, GIT_REFRESH_MS);
    },

    changed: (paths) => {
      const { children } = get();
      for (const path of paths) if (children[path]) void get().loadFolder(path);
      get().refreshGit();
    },

    refresh: async () => {
      const { children, expanded } = get();
      // Collapsed folders load afresh when expanded again.
      const shown = Object.keys(children).filter((path) => path === '' || expanded[path]);
      get().refreshGit();
      await Promise.all(shown.map((path) => get().loadFolder(path)));
    },

    setEditing: (editing) => set({ editing }),

    commitEditing: async (name) => {
      const editing = get().editing;
      set({ editing: null });
      if (!editing || !name.trim()) return;
      await attempt(async () => {
        if (editing.kind === 'create') {
          const created = await window.fidget.createEntry(editing.folder, name, editing.entry);
          await get().loadFolder(editing.folder);
          set({ selected: created });
        } else {
          const renamed = await window.fidget.renameEntry(editing.path, name);
          await get().loadFolder(parentOf(editing.path));
          set({ selected: renamed });
          // An open view follows the file to its new name.
          const layout = useLayout.getState();
          const oldTab = `${VIEW_TAB_PREFIX}${editing.path}`;
          if (layout.tabs.some((tab) => tab.id === oldTab)) {
            layout.replaceTab(oldTab, { id: `${VIEW_TAB_PREFIX}${renamed}`, kind: 'view' });
          }
        }
      });
    },

    setCopied: (copied) => set({ copied }),

    paste: async (folder) => {
      const copied = get().copied;
      if (!copied) return;
      await attempt(async () => {
        const pasted = await window.fidget.copyEntry(copied, folder);
        if (!get().expanded[folder] && folder !== '') get().toggle(folder);
        await get().loadFolder(folder);
        set({ selected: pasted });
      });
    },

    askDelete: (pendingDelete) => set({ pendingDelete }),

    confirmDelete: async () => {
      const entry = get().pendingDelete;
      set({ pendingDelete: null });
      if (!entry) return;
      await attempt(async () => {
        await window.fidget.trashEntry(entry.path);
        await get().loadFolder(parentOf(entry.path));
        const layout = useLayout.getState();
        for (const tab of layout.tabs) {
          const path = tab.id.slice(VIEW_TAB_PREFIX.length);
          const inside = path === entry.path || path.startsWith(`${entry.path}/`);
          if (tab.kind === 'view' && inside) layout.closeTab(tab.id);
        }
      });
    },

    clearError: () => set({ error: null }),
  };
});

/** What the window shows: expanded folders and open files. Main watches only these. */
function watchedPaths(): string[] {
  const folders = Object.keys(useTree.getState().expanded);
  const files = useLayout
    .getState()
    .tabs.filter((tab) => tab.kind === 'view')
    .map((tab) => tab.id.slice(VIEW_TAB_PREFIX.length));
  return [...folders, ...files];
}

/** Loads the project folder and keeps the tree in step with the disk. Returns a disconnect. */
export function connectTree(): () => void {
  const tree = useTree.getState();
  void tree.loadFolder('');
  tree.refreshGit();

  // Null, not '': with nothing expanded the first list is empty, and main must still start
  // watching the project folder and git's index.
  let last: string | null = null;
  const sync = () => {
    const paths = watchedPaths();
    const key = paths.join('\n');
    if (key === last) return;
    last = key;
    window.fidget.setWatchedFiles(paths);
  };
  sync();
  const unsubscribeTree = useTree.subscribe(sync);
  const unsubscribeLayout = useLayout.subscribe(sync);
  const disconnectFiles = window.fidget.onFilesChanged(({ paths }) =>
    useTree.getState().changed(paths),
  );
  // The agent may write anywhere, also in folders nobody expanded: git still sees it.
  const disconnectAgent = window.fidget.onAgentEvent(({ event }) => {
    if (event.type === 'tool_result' || event.type === 'turn_finished')
      useTree.getState().refreshGit();
  });

  return () => {
    unsubscribeTree();
    unsubscribeLayout();
    disconnectFiles();
    disconnectAgent();
  };
}
