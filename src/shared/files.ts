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
  | { kind: 'added' | 'modified'; start: number; end: number }
  /** Lines were removed between `after` and the next line; 0 is the top of the file. */
  | { kind: 'deleted'; after: number };

export type FileContent =
  | { kind: 'text'; text: string }
  | { kind: 'binary'; size: number }
  | { kind: 'tooLarge'; size: number };

export type ImageContent =
  { kind: 'image'; url: string; size: number } | { kind: 'tooLarge'; size: number };

export interface FilesChangedEvent {
  /** Folders whose listing changed and files whose content changed. */
  paths: string[];
}
