import { execa } from 'execa';
import { readFile, stat } from 'node:fs/promises';
import type { SimpleGit } from 'simple-git';
import { gitAt, withIndexLock } from './git-run';
import type { ChangedFile, DiffHunk, FileVersions, GitFileStatus } from '../../shared/files';
import { resolveInside } from './tree';

/**
 * The Changes window (0.2.5, D-113): what differs from the last commit, what still waits
 * for review (not in the git index), and reverting a file or one hunk to the index. Paths are project-relative; the project may be a subfolder of the
 * repository, so git's root-relative paths are cut to it.
 */

/** Git's empty tree: the base for a repository without commits. */
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const MAX_DIFF_BYTES = 2 * 1024 * 1024;
export const BINARY_SNIFF_BYTES = 8000;

interface Repo {
  git: SimpleGit;
  /** The project folder inside the repository, `''` or ending with `/`. */
  prefix: string;
}

async function openRepo(root: string): Promise<Repo | null> {
  const git = gitAt(root);
  try {
    const prefix = (await git.revparse(['--show-prefix'])).trim();
    return { git, prefix };
  } catch {
    return null;
  }
}

async function base(git: SimpleGit): Promise<string> {
  const head = await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
    (out) => out.trim(),
    () => '',
  );
  return head ? 'HEAD' : EMPTY_TREE;
}

function fileStatus(index: string, workingDir: string): GitFileStatus {
  const pair = index + workingDir;
  if (pair.includes('U') || pair === 'AA' || pair === 'DD') return 'conflicted';
  if (pair === '??') return 'untracked';
  if (index === 'A') return 'added';
  if (index === 'D' || workingDir === 'D') return 'deleted';
  return 'modified';
}

/** `git diff --numstat -z` output: counts are `-` for binary files. */
export function parseNumstat(output: string): Map<string, { added: number; removed: number }> {
  const counts = new Map<string, { added: number; removed: number }>();
  for (const record of output.split('\0')) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(record.replace(/^\n/, ''));
    if (!match) continue;
    const [, added = '-', removed = '-', file = ''] = match;
    counts.set(file, {
      added: added === '-' ? -1 : Number(added),
      removed: removed === '-' ? -1 : Number(removed),
    });
  }
  return counts;
}

export async function readText(file: string): Promise<string | 'binary' | 'tooLarge' | null> {
  try {
    const info = await stat(file);
    if (info.size > MAX_DIFF_BYTES) return 'tooLarge';
    const buffer = await readFile(file);
    if (buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return 'binary';
    return buffer.toString('utf8');
  } catch {
    return null;
  }
}

function lineCount(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
}

/** Every changed file of the project, sorted by path. Null outside a repository. */
export async function listChanges(root: string): Promise<ChangedFile[] | null> {
  const repo = await openRepo(root);
  if (!repo) return null;
  const { git, prefix } = repo;
  const status = await git.status(['--untracked-files=all', '--no-renames']);
  const since = await base(git);
  const numstat = async (...args: string[]) =>
    parseNumstat(await git.raw(['diff', '--numstat', '-z', '--no-renames', '--relative', ...args]));
  const counts = await numstat(since, '--');
  // The two lists of the window count apart: the index against the commit, the disk against the index.
  const stagedCounts = await numstat('--cached', '--');
  const pendingCounts = await numstat('--');

  const files: ChangedFile[] = [];
  for (const entry of status.files) {
    if (!entry.path.startsWith(prefix)) continue;
    const relative = entry.path.slice(prefix.length);
    const state = fileStatus(entry.index, entry.working_dir);
    const untracked = state === 'untracked';
    let added = 0;
    let removed = 0;
    let binary = false;
    const count = counts.get(relative);
    if (count) {
      binary = count.added < 0;
      added = Math.max(count.added, 0);
      removed = Math.max(count.removed, 0);
    } else if (untracked) {
      const text = await readText(resolveInside(root, relative));
      if (typeof text === 'string' && text !== 'binary' && text !== 'tooLarge') {
        added = lineCount(text);
      } else binary = text === 'binary';
    }
    const side = (count: { added: number; removed: number } | undefined) => ({
      added: Math.max(count?.added ?? 0, 0),
      removed: Math.max(count?.removed ?? 0, 0),
    });
    files.push({
      path: relative,
      status: state,
      added,
      removed,
      stagedCounts: side(stagedCounts.get(relative)),
      pendingCounts: untracked ? { added, removed: 0 } : side(pendingCounts.get(relative)),
      pending: untracked || entry.working_dir.trim() !== '',
      staged: !untracked && entry.index.trim() !== '',
      binary,
    });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Splits `git diff` output into hunks; file headers are skipped. */
export function parseHunks(diff: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  for (const line of diff.split('\n')) {
    const match = HUNK.exec(line);
    if (match) {
      current = {
        header: line,
        oldStart: Number(match[1]),
        oldLines: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newLines: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      };
      hunks.push(current);
    } else if (current && /^[ +\-\\]/.test(line)) {
      // An empty context line is a single space; a bare empty line ends the output.
      current.lines.push(line);
    } else {
      current = null;
    }
  }
  return hunks;
}

/** Hunks that wait for review: the disk against the staged version (D-113). */
export async function pendingHunks(root: string, relative: string): Promise<DiffHunk[] | null> {
  const repo = await openRepo(root);
  if (!repo) return null;
  const file = resolveInside(root, relative);
  const tracked = (await repo.git.raw(['ls-files', '--', relative])).trim() !== '';
  if (!tracked) {
    // A new file: every line is one added hunk.
    const text = await readText(file);
    if (text === null || text === 'binary' || text === 'tooLarge') return [];
    const lines = text === '' ? [] : text.replace(/\n$/, '').split('\n');
    if (lines.length === 0) return [];
    return [
      {
        header: `@@ -0,0 +1,${lines.length} @@`,
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: lines.length,
        lines: [
          ...lines.map((line) => `+${line}`),
          ...(text.endsWith('\n') ? [] : ['\\ No newline at end of file']),
        ],
      },
    ];
  }
  const diff = await repo.git.raw(['diff', '--no-color', '--no-ext-diff', '-U3', '--', relative]);
  if (/^Binary files /m.test(diff)) return [];
  return parseHunks(diff);
}

async function show(git: SimpleGit, spec: string): Promise<string | null> {
  try {
    return await git.show([spec]);
  } catch {
    // Not in that version: a new or a deleted file.
    return null;
  }
}

/** The last commit's version and the disk's, for the full diff in a tab. */
export async function fileVersions(root: string, relative: string): Promise<FileVersions | null> {
  const repo = await openRepo(root);
  if (!repo) return null;
  const since = await base(repo.git);
  const head = since === 'HEAD' ? await show(repo.git, `HEAD:./${relative}`) : null;
  const current = await readText(resolveInside(root, relative));
  if (current === 'binary' || head?.slice(0, BINARY_SNIFF_BYTES).includes('\0')) {
    return { kind: 'binary' };
  }
  if (current === 'tooLarge' || (head?.length ?? 0) > MAX_DIFF_BYTES) return { kind: 'tooLarge' };
  return { kind: 'text', head, current };
}

/**
 * "Revert": puts the version from the git index back on disk, like `git restore`, so
 * what the user staged stays (D-113).
 * Returns false for a file git does not know: the caller moves it to the trash.
 */
export async function revertFile(root: string, relative: string): Promise<boolean> {
  resolveInside(root, relative);
  const repo = await openRepo(root);
  if (!repo) throw new Error('Not a git repository');
  const tracked = (await repo.git.raw(['ls-files', '--', relative])).trim() !== '';
  if (!tracked) return false;
  await withIndexLock(() => repo.git.raw(['checkout', '--', relative]));
  return true;
}

function sameHunk(a: DiffHunk, b: Pick<DiffHunk, 'header' | 'lines'>): boolean {
  return a.header === b.header && a.lines.join('\n') === b.lines.join('\n');
}

/**
 * Reverts one hunk to the staged version. The hunk comes from the renderer, so it is
 * matched against a fresh diff: a file that changed since then is refused, not patched.
 */
export async function revertHunk(
  root: string,
  relative: string,
  hunk: Pick<DiffHunk, 'header' | 'lines'>,
): Promise<void> {
  const repo = await openRepo(root);
  if (!repo) throw new Error('Not a git repository');
  const tracked = (await repo.git.raw(['ls-files', '--', relative])).trim() !== '';
  if (!tracked) throw new Error('A new file is reverted as a whole');
  const fresh = (await pendingHunks(root, relative)) ?? [];
  const match = fresh.find((item) => sameHunk(item, hunk));
  if (!match) throw new Error('The file changed: open the changes again');
  // `git apply` takes paths from the top of the repository.
  const target = `${repo.prefix}${relative}`;
  const patch = [
    `diff --git a/${target} b/${target}`,
    `--- a/${target}`,
    `+++ b/${target}`,
    match.header,
    ...match.lines,
    '',
  ].join('\n');
  await withIndexLock(() =>
    execa('git', ['apply', '-R', '--whitespace=nowarn', '-'], {
      cwd: root,
      input: patch,
    }),
  );
}

/** Ticking a file in the Changes window: `git add`, deletions included (D-117). */
export async function stageFiles(root: string, files: string[]): Promise<void> {
  for (const file of files) resolveInside(root, file);
  const repo = await openRepo(root);
  if (!repo) throw new Error('Not a git repository');
  if (files.length > 0) await withIndexLock(() => repo.git.raw(['add', '-A', '--', ...files]));
}

/** Unticking: the file leaves the index, its changes stay on disk (D-117). */
export async function unstageFiles(root: string, files: string[]): Promise<void> {
  for (const file of files) resolveInside(root, file);
  const repo = await openRepo(root);
  if (!repo) throw new Error('Not a git repository');
  if (files.length === 0) return;
  if ((await base(repo.git)) === 'HEAD') {
    await withIndexLock(() => repo.git.raw(['reset', '-q', 'HEAD', '--', ...files]));
  } else {
    // No commit yet: nothing to reset to, the files just leave the index.
    await withIndexLock(() => repo.git.raw(['rm', '-q', '--cached', '-r', '--', ...files]));
  }
}

/** Commits what is in the index with the user's message (D-117). */
export async function commitStaged(root: string, message: string): Promise<void> {
  if (message.trim() === '') throw new Error('The commit message is empty');
  const repo = await openRepo(root);
  if (!repo) throw new Error('Not a git repository');
  // The message goes through stdin: no quoting, any length, any characters.
  await withIndexLock(() =>
    execa('git', ['commit', '-q', '-F', '-'], { cwd: root, input: message }),
  );
}
