import { execa } from 'execa';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gitAt, withIndexLock } from './git-run';
import type { CommitSummary, InitDefaults, InitOptions, RepositoryState } from '../../shared/git';
import { HISTORY_PAGE } from '../../shared/git';

/**
 * The Git window (0.2.7, D-120): the branch and its remote, push and pull with the commits
 * they would move, the history tab (D-123), and `git init` for a folder outside any repository.
 */

/** The window lists what waits for push or pull; the full history is a tab (D-123). */
const LISTED_COMMITS = 50;
/** Push, pull and fetch wait for the network, but never forever. */
const NETWORK_TIMEOUT_MS = 120_000;
const FIELD = '\x1f';
const LOG_FORMAT = `--format=%h${FIELD}%s${FIELD}%an${FIELD}%aI`;

interface BranchHeaders {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
}

/** The `# branch.*` lines of `git status --porcelain=v2 --branch`. */
export function parseBranchHeaders(output: string): BranchHeaders {
  const headers: BranchHeaders = { branch: null, upstream: null, ahead: 0, behind: 0 };
  for (const line of output.split('\n')) {
    const [mark, key, ...rest] = line.split(' ');
    if (mark !== '#') continue;
    const value = rest.join(' ');
    if (key === 'branch.head') headers.branch = value === '(detached)' ? null : value;
    else if (key === 'branch.upstream') headers.upstream = value;
    else if (key === 'branch.ab') {
      const match = /^\+(\d+) -(\d+)$/.exec(value);
      if (match) {
        headers.ahead = Number(match[1]);
        headers.behind = Number(match[2]);
      }
    }
  }
  return headers;
}

/** `git log` with fields split by the unit separator, one commit per line. */
export function parseLog(output: string): CommitSummary[] {
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash = '', subject = '', author = '', date = ''] = line.split(FIELD);
      return { hash, subject, author, date };
    });
}

function gitIsMissing(error: unknown): boolean {
  return error instanceof Error && /ENOENT|not found|is not recognized/i.test(error.message);
}

export async function repositoryState(root: string): Promise<RepositoryState> {
  const git = gitAt(root);
  try {
    await git.revparse(['--show-prefix']);
  } catch (error) {
    if (gitIsMissing(error)) return { kind: 'missing' };
    return { kind: 'none' };
  }
  const status = await git.raw([
    'status',
    '--porcelain=v2',
    '--branch',
    '--untracked-files=no',
    '--ignore-submodules',
  ]);
  const headers = parseBranchHeaders(status);
  const remotes = (await git.raw(['remote'])).split('\n').filter(Boolean);
  const hasCommits = await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
    (out) => out.trim() !== '',
    () => false,
  );
  const commits = (range: string[]) =>
    git
      .raw(['log', `-${LISTED_COMMITS}`, LOG_FORMAT, ...range, '--'])
      .then(parseLog)
      .catch(() => []);
  let outgoing: CommitSummary[] = [];
  let incoming: CommitSummary[] = [];
  if (hasCommits && headers.upstream) {
    [outgoing, incoming] = await Promise.all([commits(['@{u}..HEAD']), commits(['HEAD..@{u}'])]);
  } else if (hasCommits && remotes.length > 0) {
    // An unpublished branch: what no remote has yet goes with its first push.
    outgoing = await commits(['HEAD', '--not', '--remotes']);
  }
  return {
    kind: 'repository',
    repository: { ...headers, remotes, hasCommits, outgoing, incoming },
  };
}

/** A page of `git log` from HEAD, for the history tab; empty without commits. */
export async function history(root: string, skip: number): Promise<CommitSummary[]> {
  return gitAt(root)
    .raw(['log', `-${HISTORY_PAGE}`, `--skip=${skip}`, LOG_FORMAT, '--'])
    .then(parseLog)
    .catch(() => []);
}

/** Git's own words from a failed command, without the command line execa adds. */
function gitError(error: unknown): Error {
  if (error && typeof error === 'object' && 'stderr' in error) {
    const stderr = String((error as { stderr: unknown }).stderr).trim();
    if (stderr) return new Error(stderr);
  }
  if (error && typeof error === 'object' && 'timedOut' in error && error.timedOut) {
    return new Error('Git did not answer in time');
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Push, pull and fetch use the user's own credentials: ssh-agent or the credential helper.
 * With no terminal to type a password in, git must fail instead of waiting for one.
 */
async function network(root: string, args: string[]): Promise<void> {
  try {
    await execa('git', args, {
      cwd: root,
      timeout: NETWORK_TIMEOUT_MS,
      env: { GIT_TERMINAL_PROMPT: '0' },
    });
  } catch (error) {
    throw gitError(error);
  }
}

async function requireRepository(root: string) {
  const state = await repositoryState(root);
  if (state.kind !== 'repository') throw new Error('Not a git repository');
  return state.repository;
}

/** A branch without an upstream is published to `origin`, or the only remote there is. */
export async function push(root: string): Promise<void> {
  const repository = await requireRepository(root);
  if (!repository.branch) throw new Error('HEAD is detached: check out a branch to push');
  if (repository.upstream) return network(root, ['push']);
  const remote = repository.remotes.includes('origin') ? 'origin' : repository.remotes[0];
  if (!remote) throw new Error('The repository has no remote');
  return network(root, ['push', '-u', remote, repository.branch]);
}

/** Merges or rebases as the user's config says; `--no-edit` keeps git from opening an editor. */
export async function pull(root: string): Promise<void> {
  const repository = await requireRepository(root);
  if (!repository.upstream) throw new Error('The branch tracks no remote branch');
  return network(root, ['pull', '--no-edit']);
}

export async function fetch(root: string): Promise<void> {
  await requireRepository(root);
  return network(root, ['fetch', '--quiet']);
}

export async function initDefaults(root: string): Promise<InitDefaults> {
  const git = gitAt(root);
  const branch = await git
    .raw(['config', '--get', 'init.defaultBranch'])
    .then((out) => out.trim())
    .catch(() => '');
  const gitignore = await readFile(path.join(root, '.gitignore'), 'utf8').catch(() => '');
  return { branch: branch || 'main', gitignore };
}

/**
 * `git init` with the chosen branch, the `.gitignore` from the form and, if asked, the
 * first commit of everything. `symbolic-ref` names the branch on any git version.
 */
export async function initRepository(root: string, options: InitOptions): Promise<void> {
  const state = await repositoryState(root);
  if (state.kind === 'missing') throw new Error('Git is not installed');
  if (state.kind === 'repository') throw new Error('The folder is already in a repository');
  const branch = options.branch.trim();
  try {
    await execa('git', ['check-ref-format', '--branch', branch], { cwd: root });
  } catch {
    throw new Error(`"${branch}" is not a valid branch name`);
  }
  try {
    await execa('git', ['init', '--quiet'], { cwd: root });
    await execa('git', ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], { cwd: root });
    if (options.gitignore.trim() !== '') {
      await writeFile(
        path.join(root, '.gitignore'),
        `${options.gitignore.replace(/\s+$/, '')}\n`,
        'utf8',
      );
    }
    const message = options.firstCommitMessage?.trim();
    if (message) {
      await withIndexLock(() => execa('git', ['add', '--all'], { cwd: root }));
      await withIndexLock(() =>
        execa('git', ['commit', '-q', '--allow-empty', '-F', '-'], { cwd: root, input: message }),
      );
    }
  } catch (error) {
    throw gitError(error);
  }
}
