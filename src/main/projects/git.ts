import { simpleGit } from 'simple-git';
import type { GitFileStatus, GitStatus } from '../../shared/files';

/** `git check-ignore` takes paths as arguments; this keeps the command line short. */
const CHECK_CHUNK = 400;

/** Paths git ignores, from the given project-relative ones. Outside a repository: none. */
export async function ignoredPaths(root: string, paths: string[]): Promise<Set<string>> {
  const ignored = new Set<string>();
  const git = simpleGit(root);
  for (let start = 0; start < paths.length; start += CHECK_CHUNK) {
    try {
      for (const item of await git.checkIgnore(paths.slice(start, start + CHECK_CHUNK))) {
        ignored.add(item.replace(/\/$/, ''));
      }
    } catch {
      // Not a repository, or git is missing: nothing is dimmed.
      return ignored;
    }
  }
  return ignored;
}

function fileStatus(index: string, workingDir: string): GitFileStatus {
  const pair = index + workingDir;
  if (pair.includes('U') || pair === 'AA' || pair === 'DD') return 'conflicted';
  if (pair === '??') return 'untracked';
  if (index === 'R' || index === 'C') return 'renamed';
  if (index === 'A') return 'added';
  if (index === 'D' || workingDir === 'D') return 'deleted';
  return 'modified';
}

/**
 * Status of every changed file, keyed by project-relative path. The project may be a
 * subfolder of the repository, so git's root-relative paths are cut to it.
 * Null when the folder is not in a repository (0.2.7 handles such folders).
 */
export async function gitStatus(root: string): Promise<GitStatus | null> {
  const git = simpleGit(root);
  try {
    const prefix = (await git.revparse(['--show-prefix'])).trim();
    const status = await git.status();
    const files: Record<string, GitFileStatus> = {};
    for (const file of status.files) {
      if (!file.path.startsWith(prefix)) continue;
      // An untracked folder comes as one `dir/` entry; everything inside it is untracked.
      const relative = file.path.slice(prefix.length).replace(/\/$/, '');
      if (relative) files[relative] = fileStatus(file.index, file.working_dir);
    }
    return { files };
  } catch {
    return null;
  }
}

/** The repository's `.git` folder, watched so a commit in a terminal updates the colors. */
export async function gitDir(root: string): Promise<string | null> {
  try {
    return (await simpleGit(root).revparse(['--absolute-git-dir'])).trim();
  } catch {
    return null;
  }
}
