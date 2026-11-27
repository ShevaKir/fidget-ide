import { watch, type FSWatcher } from 'chokidar';
import type { WebContents } from 'electron';
import path from 'node:path';
import { IpcChannel } from '../../shared/ipc';
import { gitDir } from './git';
import { resolveInside, toRelative } from './tree';

const DEBOUNCE_MS = 150;

interface ProjectWatcher {
  root: string;
  watcher: FSWatcher;
  /** Project-relative paths the window asked for. */
  watched: Set<string>;
  pending: Set<string>;
  timer?: ReturnType<typeof setTimeout>;
  /** `.git` files are watched; false outside a repository until `git init`. */
  gitWatched: boolean;
}

/**
 * One watcher per project window. Only expanded folders and open files are watched, one
 * level deep, so a large repository costs as much as what is on screen (0.2.4).
 */
const watchers = new WeakMap<WebContents, ProjectWatcher>();

function flush(contents: WebContents, state: ProjectWatcher): void {
  const paths = [...state.pending];
  state.pending.clear();
  if (!contents.isDestroyed()) contents.send(IpcChannel.FilesChanged, { paths });
}

function schedule(contents: WebContents, state: ProjectWatcher, relative: string | null): void {
  if (relative !== null) state.pending.add(relative);
  clearTimeout(state.timer);
  state.timer = setTimeout(() => flush(contents, state), DEBOUNCE_MS);
}

/**
 * A commit or `git add` in a terminal changes these, not the files in the tree: the index
 * and branch refs on commit and checkout, `FETCH_HEAD` on fetch and pull.
 */
function addGitFiles(state: ProjectWatcher): void {
  void gitDir(state.root).then((dir) => {
    if (!dir || state.gitWatched) return;
    state.gitWatched = true;
    state.watcher.add([
      path.join(dir, 'index'),
      path.join(dir, 'HEAD'),
      path.join(dir, 'refs', 'heads'),
      path.join(dir, 'FETCH_HEAD'),
    ]);
  });
}

/** After `git init` from the Git window. */
export function watchGit(contents: WebContents): void {
  const state = watchers.get(contents);
  if (state && !state.gitWatched) addGitFiles(state);
}

function start(contents: WebContents, root: string): ProjectWatcher {
  const watcher = watch([], { depth: 0, ignoreInitial: true, followSymlinks: false });
  const state: ProjectWatcher = {
    root,
    watcher,
    watched: new Set(),
    pending: new Set(),
    gitWatched: false,
  };

  watcher.on('all', (event, file) => {
    const absolute = path.resolve(file);
    const inside = path.relative(root, absolute);
    // Outside the project only git's own files are watched: the status may have changed.
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
      schedule(contents, state, null);
      return;
    }
    const relative = toRelative(root, absolute);
    // `git init` in a terminal: the new repository's files are watched from now on.
    if (!state.gitWatched && relative === '.git') addGitFiles(state);
    if (event === 'change') schedule(contents, state, relative);
    else schedule(contents, state, toRelative(root, path.dirname(absolute)));
  });
  watcher.on('error', () => {
    // A folder that disappeared or ran out of watch handles: the tree still works on refresh.
  });

  addGitFiles(state);

  contents.once('destroyed', () => {
    clearTimeout(state.timer);
    void watcher.close();
  });
  watchers.set(contents, state);
  return state;
}

/** Replaces the watched set with what the window shows now: the root is always watched. */
export function setWatched(contents: WebContents, root: string, paths: string[]): void {
  const state = watchers.get(contents) ?? start(contents, root);
  const next = new Set(['', ...paths]);
  for (const relative of state.watched) {
    if (!next.has(relative)) state.watcher.unwatch(resolveInside(root, relative));
  }
  const added = [...next].filter((relative) => !state.watched.has(relative));
  if (added.length > 0) state.watcher.add(added.map((relative) => resolveInside(root, relative)));
  state.watched = next;
}
