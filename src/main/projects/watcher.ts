import { watch, type FSWatcher } from 'chokidar';
import type { WebContents } from 'electron';
import path from 'node:path';
import { IpcChannel } from '../../shared/ipc';
import { gitDir } from './git';
import { resolveInside, toRelative } from './tree';

const DEBOUNCE_MS = 150;

interface ProjectWatcher {
  root: string;
  /**
   * One chokidar instance per watched path. `unwatch()` on a shared instance would also
   * ignore the path for its parent from then on, so its deletion or re-creation would never
   * reach the tree; closing a separate instance has no such side effect.
   */
  watchers: Map<string, FSWatcher>;
  /** git's own files (index, HEAD, refs): outside the tree, always watched. */
  git: FSWatcher | null;
  pending: Set<string>;
  timer?: ReturnType<typeof setTimeout>;
  contents: WebContents;
}

/**
 * One watcher set per project window. Only expanded folders and open files are watched, one
 * level deep, so a large repository costs as much as what is on screen (0.2.4).
 */
const watchers = new WeakMap<WebContents, ProjectWatcher>();

function flush(state: ProjectWatcher): void {
  const paths = [...state.pending];
  state.pending.clear();
  if (!state.contents.isDestroyed()) state.contents.send(IpcChannel.FilesChanged, { paths });
}

function schedule(state: ProjectWatcher, relative: string | null): void {
  if (relative !== null) state.pending.add(relative);
  clearTimeout(state.timer);
  state.timer = setTimeout(() => flush(state), DEBOUNCE_MS);
}

/**
 * A commit or `git add` in a terminal changes these, not the files in the tree: the index
 * and branch refs on commit and checkout, `FETCH_HEAD` on fetch and pull.
 */
function addGitFiles(state: ProjectWatcher): void {
  void gitDir(state.root).then((dir) => {
    if (!dir || state.git) return;
    state.git = watch(
      [
        path.join(dir, 'index'),
        path.join(dir, 'HEAD'),
        path.join(dir, 'refs', 'heads'),
        path.join(dir, 'FETCH_HEAD'),
      ],
      { depth: 0, ignoreInitial: true, followSymlinks: false },
    );
    // Only the status may have changed: no tree folder to reload.
    state.git.on('all', () => schedule(state, null));
    state.git.on('error', () => {});
  });
}

/** After `git init` from the Git window. */
export function watchGit(contents: WebContents): void {
  const state = watchers.get(contents);
  if (state && !state.git) addGitFiles(state);
}

function onEvent(state: ProjectWatcher, event: string, file: string): void {
  const absolute = path.resolve(file);
  const inside = path.relative(state.root, absolute);
  if (inside.startsWith('..') || path.isAbsolute(inside)) return;
  const relative = toRelative(state.root, absolute);
  // `git init` in a terminal: the new repository's files are watched from now on.
  if (!state.git && relative === '.git') addGitFiles(state);
  if (event === 'change') {
    schedule(state, relative);
    return;
  }
  schedule(state, toRelative(state.root, path.dirname(absolute)));
  if (!state.watchers.has(relative)) return;
  if (event === 'add' || event === 'addDir') {
    // A watched path deleted and created again, e.g. a build output folder: the old
    // instance went with it. Watch it afresh and reload it, files may already be inside.
    watchPath(state, relative, true);
    schedule(state, relative);
  } else if (event === 'unlinkDir' || event === 'unlink') {
    schedule(state, relative);
  }
}

function watchPath(state: ProjectWatcher, relative: string, replace = false): void {
  const old = state.watchers.get(relative);
  if (old && !replace) return;
  if (old) void old.close();
  const watcher = watch(resolveInside(state.root, relative), {
    depth: 0,
    ignoreInitial: true,
    followSymlinks: false,
  });
  watcher.on('all', (event, file) => onEvent(state, event, file));
  watcher.on('error', () => {
    // A folder that disappeared or ran out of watch handles: the tree still works on refresh.
  });
  state.watchers.set(relative, watcher);
}

function start(contents: WebContents, root: string): ProjectWatcher {
  const state: ProjectWatcher = {
    root,
    watchers: new Map(),
    git: null,
    pending: new Set(),
    contents,
  };
  addGitFiles(state);
  contents.once('destroyed', () => {
    clearTimeout(state.timer);
    for (const watcher of state.watchers.values()) void watcher.close();
    void state.git?.close();
  });
  watchers.set(contents, state);
  return state;
}

/** Replaces the watched set with what the window shows now: the root is always watched. */
export function setWatched(contents: WebContents, root: string, paths: string[]): void {
  const state = watchers.get(contents) ?? start(contents, root);
  const next = new Set(['', ...paths]);
  for (const [relative, watcher] of state.watchers) {
    if (next.has(relative)) continue;
    void watcher.close();
    state.watchers.delete(relative);
  }
  for (const relative of next) watchPath(state, relative);
}
