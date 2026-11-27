/** Project files: paths are relative to the project folder, with forward slashes. */

export interface TreeEntry {
  name: string;
  path: string;
  kind: 'file' | 'folder';
  /** Git ignores it, or it is `.git` itself: shown dimmed, not hidden (D-105). */
  ignored: boolean;
}

export type GitFileStatus =
  'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';

export interface GitStatus {
  /** Changed files; an untracked folder is one entry for everything inside it. */
  files: Record<string, GitFileStatus>;
}

/** Lines of a file that differ from the last commit, numbered from 1 (0.2.4). */
export type LineChange =
  | { kind: 'added'; start: number; end: number }
  /** `old` holds the committed text of the changed lines, shown on a click (0.2.5). */
  | { kind: 'modified'; start: number; end: number; old: string[] }
  /** Lines were removed between `after` and the next line; 0 is the top of the file. */
  | { kind: 'deleted'; after: number; old: string[] };

export type FileContent =
  | { kind: 'text'; text: string }
  | { kind: 'binary'; size: number }
  | { kind: 'tooLarge'; size: number };

export type ImageContent =
  { kind: 'image'; url: string; size: number } | { kind: 'tooLarge'; size: number };

export type BinaryContent =
  { kind: 'binary'; data: Uint8Array } | { kind: 'tooLarge'; size: number };

/** A `.scad` file rendered by the user's OpenSCAD (0.3.3). */
export type ScadRender =
  | { kind: 'stl'; data: Uint8Array; ms: number }
  | { kind: 'error'; message: string }
  /** OpenSCAD is not installed or not found. */
  | { kind: 'missing' }
  /** A newer render of the same file replaced this one. */
  | { kind: 'cancelled' };

export interface FilesChangedEvent {
  /** Folders whose listing changed and files whose content changed. */
  paths: string[];
}

/**
 * A changed file in the Changes window (0.2.5). Counts compare with the last commit, as the
 * marks in the file view do. `pending` changes wait for review: not staged yet (D-113).
 */
export interface ChangedFile {
  path: string;
  status: GitFileStatus;
  added: number;
  removed: number;
  /** Something differs from the staged version, or the file is new to git. */
  pending: boolean;
  /** Some changes are in the git index, staged outside Fidget IDE. */
  staged: boolean;
  /** Counts are unknown for binary files. */
  binary: boolean;
  /** Lines in the index against the last commit: the "Staged" list (D-117). */
  stagedCounts: LineCounts;
  /** Lines on disk against the index: the "Changes" list. */
  pendingCounts: LineCounts;
}

export interface LineCounts {
  added: number;
  removed: number;
}

/** One piece of `git diff`: changes that wait for review, with three lines of context. */
export interface DiffHunk {
  /** The `@@ -a,b +c,d @@` line, exactly as git wrote it. */
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Lines with git's first character: space, `+`, `-` or `\` (no newline at end). */
  lines: string[];
}

/** Both sides of a file for the full diff: the last commit and the disk. */
export type FileVersions =
  | { kind: 'text'; head: string | null; current: string | null }
  | { kind: 'binary' }
  | { kind: 'tooLarge' };

/** Bytes of code per language, as GitHub counts them (0.2.8, D-125). */
export interface LanguageStat {
  name: string;
  /** GitHub linguist's color for the language. */
  color: string;
  bytes: number;
  files: number;
}

export interface LanguageStats {
  /** Largest first. */
  languages: LanguageStat[];
  totalBytes: number;
}
