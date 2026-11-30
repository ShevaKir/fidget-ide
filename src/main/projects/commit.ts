import type { SimpleGit } from 'simple-git';
import type { FileVersions } from '../../shared/files';
import { COMMIT_HASH, type CommitDetails, type CommitFile } from '../../shared/git';
import { BINARY_SNIFF_BYTES, EMPTY_TREE, MAX_DIFF_BYTES } from './changes';
import { gitAt } from './git-run';

/**
 * A commit's tab (0.3.9, D-124): its message, its files and the diff of each one. A merge
 * is shown against its first parent, the first commit against an empty tree.
 */

const FIELD = '\x1f';
const DETAILS_FORMAT = ['%H', '%an', '%ae', '%aI', '%P', '%B'].join(FIELD);

function requireHash(hash: string): string {
  if (!COMMIT_HASH.test(hash)) throw new Error('Not a commit hash');
  return hash;
}

/** `git diff --numstat -z`: renames come as an empty path followed by the old and new ones. */
export function parseNumstatZ(output: string): CommitFile[] {
  const parts = output.split('\0');
  const files: CommitFile[] = [];
  for (let index = 0; index < parts.length; index++) {
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(parts[index] ?? '');
    if (!match) continue;
    const added = match[1] === '-' ? null : Number(match[1]);
    const removed = match[2] === '-' ? null : Number(match[2]);
    if (match[3]) {
      files.push({ path: match[3], added, removed });
    } else {
      const oldPath = parts[index + 1] ?? '';
      const path = parts[index + 2] ?? '';
      index += 2;
      files.push({ path, oldPath, added, removed });
    }
  }
  return files;
}

/** What the commit is compared with: its first parent, or nothing at all. */
function baseOf(parents: string[]): string {
  return parents[0] ?? EMPTY_TREE;
}

async function parentsOf(git: SimpleGit, hash: string): Promise<string[]> {
  const line = await git.raw(['show', '-s', '--format=%P', `${hash}^{commit}`]);
  return line.trim().split(' ').filter(Boolean);
}

export async function commitDetails(root: string, hash: string): Promise<CommitDetails> {
  const git = gitAt(root);
  const raw = await git.raw([
    'show',
    '-s',
    `--format=${DETAILS_FORMAT}`,
    `${requireHash(hash)}^{commit}`,
  ]);
  const [full = '', author = '', email = '', date = '', parentLine = '', message = ''] =
    raw.split(FIELD);
  const parents = parentLine.trim().split(' ').filter(Boolean);
  const [subject = '', ...rest] = message.trim().split('\n');
  const numstat = await git.raw(['diff', '--numstat', '-z', '-M', baseOf(parents), full]);
  return {
    hash: full,
    subject,
    body: rest.join('\n').trim(),
    author,
    email,
    date,
    parents,
    files: parseNumstatZ(numstat),
  };
}

async function showAt(git: SimpleGit, spec: string): Promise<string | null> {
  try {
    return await git.show([spec]);
  } catch {
    // Not in that version: the file was added or deleted by the commit.
    return null;
  }
}

/** A file before and after the commit, for the same diff editor as the Changes mode. */
export async function commitFileVersions(
  root: string,
  hash: string,
  file: string,
  oldPath?: string,
): Promise<FileVersions> {
  const git = gitAt(root);
  const parents = await parentsOf(git, requireHash(hash));
  // `rev:path` reads the path from the top of the repository.
  const before = parents[0] ? await showAt(git, `${parents[0]}:${oldPath ?? file}`) : null;
  const after = await showAt(git, `${hash}:${file}`);
  const binary = [before, after].some((text) => text?.slice(0, BINARY_SNIFF_BYTES).includes('\0'));
  if (binary) return { kind: 'binary' };
  if ((before?.length ?? 0) > MAX_DIFF_BYTES || (after?.length ?? 0) > MAX_DIFF_BYTES) {
    return { kind: 'tooLarge' };
  }
  return { kind: 'text', head: before, current: after };
}

/** The commit's message, stat and patch against its first parent, as the model reads them. */
export async function commitText(root: string, hash: string): Promise<string> {
  const git = gitAt(root);
  const parents = await parentsOf(git, requireHash(hash));
  const message = await git.raw(['show', '-s', '--format=%B', hash]);
  const range = [baseOf(parents), hash];
  const stat = await git.raw(['diff', '--stat', '--no-color', '-M', ...range]);
  const patch = await git.raw(['diff', '-U3', '--no-color', '--no-ext-diff', '-M', ...range]);
  return [
    `Commit message:\n${message.trim()}`,
    parents.length > 1 ? `A merge; the diff is against its first parent.` : '',
    parents.length === 0 ? `The first commit of the repository.` : '',
    stat.trimEnd(),
    patch.trimEnd(),
  ]
    .filter(Boolean)
    .join('\n\n');
}
