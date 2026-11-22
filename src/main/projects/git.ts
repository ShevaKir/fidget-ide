import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import type { GitFileStatus, GitStatus, LineChange } from '../../shared/files';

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

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Reads `git diff -U0`: line numbers from hunk headers, old text from `-` lines. */
export function parseLineChanges(diff: string): LineChange[] {
  const changes: LineChange[] = [];
  let old: string[] | null = null;
  for (const line of diff.split('\n')) {
    const match = HUNK.exec(line);
    if (!match) {
      if (old && line.startsWith('-')) old.push(line.slice(1));
      continue;
    }
    old = [];
    const removed = match[2] === undefined ? 1 : Number(match[2]);
    const start = Number(match[3]);
    const added = match[4] === undefined ? 1 : Number(match[4]);
    const end = start + added - 1;
    if (added === 0) {
      changes.push({ kind: 'deleted', after: start, old });
    } else if (removed === 0) {
      changes.push({ kind: 'added', start, end });
    } else {
      // One hunk may change some lines and add more after them, as Rider shows it.
      const changedEnd = Math.min(end, start + removed - 1);
      changes.push({ kind: 'modified', start, end: changedEnd, old });
      if (changedEnd < end) changes.push({ kind: 'added', start: changedEnd + 1, end });
    }
  }
  return changes;
}

/**
 * How a file differs from the last commit, staged changes included (D-105): what the
 * agent changed stays marked until it is committed. Null outside a repository.
 */
function toRelative(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

export async function lineChanges(root: string, file: string): Promise<LineChange[] | null> {
  const relative = toRelative(root, file);
  const git = simpleGit(root);
  try {
    await git.revparse(['--show-prefix']);
  } catch {
    return null;
  }
  try {
    const tracked = (await git.raw(['ls-files', '--', relative])).trim() !== '';
    // An ignored file is not git's business: no marks at all.
    if (!tracked && (await ignoredPaths(root, [relative])).size > 0) return [];
    const whole = async (): Promise<LineChange[]> => {
      const text = await readFile(file, 'utf8');
      const lines = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
      return lines > 0 ? [{ kind: 'added', start: 1, end: lines }] : [];
    };
    // A new file, or a repository without commits yet: every line is new.
    if (!tracked) return await whole();
    const hasHead = await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
      (out) => out.trim() !== '',
      () => false,
    );
    if (!hasHead) return await whole();
    const diff = await git.raw([
      'diff',
      '--no-color',
      '--no-ext-diff',
      '-U0',
      'HEAD',
      '--',
      relative,
    ]);
    return parseLineChanges(diff);
  } catch {
    return null;
  }
}
