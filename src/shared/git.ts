/** The Git window (0.2.7, D-120): the branch, its remote and the latest commits. */

export interface CommitSummary {
  /** Short hash, as `git log --format=%h` prints it. */
  hash: string;
  subject: string;
  author: string;
  /** ISO time of the commit. */
  date: string;
}

export interface Repository {
  /** Null on a detached HEAD. */
  branch: string | null;
  /** `origin/main` and the like; null when the branch tracks nothing. */
  upstream: string | null;
  /** Commits not pushed yet and commits not pulled yet, as of the last fetch. */
  ahead: number;
  behind: number;
  remotes: string[];
  /** False in a fresh repository: the window says there is nothing yet. */
  hasCommits: boolean;
  /**
   * Commits that wait for push, newest first: not on the upstream, or on no remote at all
   * for an unpublished branch. Cut to a few dozen; `ahead` has the real count.
   */
  outgoing: CommitSummary[];
  /** Commits on the upstream not pulled yet, as of the last fetch. */
  incoming: CommitSummary[];
}

/** One page of the history tab (D-123). */
export const HISTORY_PAGE = 100;

export type RepositoryState =
  | { kind: 'repository'; repository: Repository }
  /** The folder is not in a repository: the window offers `git init`. */
  | { kind: 'none' }
  /** Git itself is not installed. */
  | { kind: 'missing' };

/** What the init form starts with. */
export interface InitDefaults {
  /** `init.defaultBranch` from the user's git config, or `main`. */
  branch: string;
  /** The folder's own `.gitignore`, if it already has one. */
  gitignore: string;
}

export interface InitOptions {
  branch: string;
  /** Written to `.gitignore`; empty leaves the file alone. */
  gitignore: string;
  /** Null skips the first commit. */
  firstCommitMessage: string | null;
}
