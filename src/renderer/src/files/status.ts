import type { GitFileStatus, GitStatus } from '../../../shared/files';

/** One letter next to the name, as in VS Code. */
export const statusLetter: Record<GitFileStatus, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: 'C',
};

export interface StatusIndex {
  files: Map<string, GitFileStatus>;
  /** Folders that contain changes, with the status their name takes. */
  folders: Map<string, GitFileStatus>;
  /** Untracked folders: git reports them as one entry, not file by file. */
  untrackedFolders: string[];
}

function parents(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** A folder with any tracked change shows as modified; one with only new files, as new. */
function mergeFolder(current: GitFileStatus | undefined, next: GitFileStatus): GitFileStatus {
  if (current === 'conflicted' || next === 'conflicted') return 'conflicted';
  if (current === undefined) return next === 'untracked' ? 'untracked' : 'modified';
  if (current === 'untracked' && next === 'untracked') return 'untracked';
  return 'modified';
}

export function indexStatus(git: GitStatus | null): StatusIndex {
  const files = new Map<string, GitFileStatus>();
  const folders = new Map<string, GitFileStatus>();
  const untrackedFolders: string[] = [];
  for (const [path, status] of Object.entries(git?.files ?? {})) {
    files.set(path, status);
    for (const folder of parents(path))
      folders.set(folder, mergeFolder(folders.get(folder), status));
  }
  // `dir/` for an untracked folder: `dir` itself is in `files`, git does not say if it is one.
  for (const [path, status] of files) {
    if (status === 'untracked') untrackedFolders.push(`${path}/`);
  }
  return { files, folders, untrackedFolders };
}

export function statusOf(
  index: StatusIndex,
  path: string,
  kind: 'file' | 'folder',
): GitFileStatus | undefined {
  const own =
    kind === 'folder' ? (index.folders.get(path) ?? index.files.get(path)) : index.files.get(path);
  if (own) return own;
  return index.untrackedFolders.some((folder) => path.startsWith(folder)) ? 'untracked' : undefined;
}
