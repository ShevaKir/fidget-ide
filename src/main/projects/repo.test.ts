import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetch,
  history,
  initDefaults,
  initRepository,
  parseBranchHeaders,
  parseLog,
  pull,
  push,
  repositoryState,
} from './repo';
import { gitignoreInput } from './gitignore';

let root: string;

function git(folder: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
}

function folder(name: string): string {
  const full = path.join(root, name);
  mkdirSync(full, { recursive: true });
  return full;
}

const identity = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'fidget-repo-')));
  for (const [key, value] of Object.entries(identity)) vi.stubEnv(key, value);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('parsers', () => {
  it('reads the branch, its upstream and the counts', () => {
    expect(
      parseBranchHeaders(
        '# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n',
      ),
    ).toEqual({ branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1 });
    expect(parseBranchHeaders('# branch.oid (initial)\n# branch.head (detached)\n')).toEqual({
      branch: null,
      upstream: null,
      ahead: 0,
      behind: 0,
    });
  });

  it('reads log lines split by the unit separator', () => {
    expect(parseLog('a1b2\x1ffix: it\x1fAnn\x1f2026-11-27T10:00:00+02:00\n')).toEqual([
      { hash: 'a1b2', subject: 'fix: it', author: 'Ann', date: '2026-11-27T10:00:00+02:00' },
    ]);
  });
});

describe('a folder without git', () => {
  it('is offered init with the default branch and its own .gitignore', async () => {
    const project = folder('plain');
    writeFileSync(path.join(project, '.gitignore'), 'dist/\n');
    expect(await repositoryState(project)).toEqual({ kind: 'none' });
    const defaults = await initDefaults(project);
    expect(defaults.gitignore).toBe('dist/\n');
    expect(defaults.branch).toMatch(/\S/);
  });

  it('becomes a repository with the branch, .gitignore and first commit', async () => {
    const project = folder('plain');
    writeFileSync(path.join(project, 'app.js'), 'run()\n');
    mkdirSync(path.join(project, 'node_modules'));
    writeFileSync(path.join(project, 'node_modules', 'x.js'), '\n');
    await initRepository(project, {
      branch: 'trunk',
      gitignore: 'node_modules/\n\n',
      firstCommitMessage: 'Initial commit',
    });
    expect(readFileSync(path.join(project, '.gitignore'), 'utf8')).toBe('node_modules/\n');
    expect(git(project, 'branch', '--show-current')).toBe('trunk\n');
    expect(git(project, 'log', '--format=%s')).toBe('Initial commit\n');
    expect(git(project, 'show', '--name-only', '--format=', 'HEAD')).toBe('.gitignore\napp.js\n');
    expect((await history(project, 0)).map((commit) => commit.subject)).toEqual(['Initial commit']);
  });

  it('can skip the first commit and refuses a bad branch name', async () => {
    const project = folder('plain');
    await expect(
      initRepository(project, { branch: 'a..b', gitignore: '', firstCommitMessage: null }),
    ).rejects.toThrow('not a valid branch name');
    await initRepository(project, { branch: 'main', gitignore: '', firstCommitMessage: null });
    const state = await repositoryState(project);
    expect(state).toEqual({
      kind: 'repository',
      repository: {
        branch: 'main',
        upstream: null,
        ahead: 0,
        behind: 0,
        remotes: [],
        hasCommits: false,
        outgoing: [],
        incoming: [],
      },
    });
    await expect(
      initRepository(project, { branch: 'main', gitignore: '', firstCommitMessage: null }),
    ).rejects.toThrow('already in a repository');
  });
});

describe('push and pull', () => {
  function cloneWithRemote() {
    const remote = folder('remote.git');
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const project = folder('project');
    git(project, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(project, 'a.txt'), 'a\n');
    git(project, 'add', '.');
    git(project, 'commit', '-q', '-m', 'first');
    git(project, 'remote', 'add', 'origin', remote);
    return { remote, project };
  }

  it('publishes a new branch, then counts commits to push', async () => {
    const { remote, project } = cloneWithRemote();
    let state = await repositoryState(project);
    // An unpublished branch: all of it goes with the first push.
    expect(state.kind === 'repository' && state.repository).toMatchObject({
      upstream: null,
      outgoing: [{ subject: 'first' }],
    });
    await push(project);
    expect(git(remote, 'log', '--format=%s', 'main')).toBe('first\n');
    writeFileSync(path.join(project, 'a.txt'), 'b\n');
    git(project, 'commit', '-q', '-am', 'second');
    state = await repositoryState(project);
    expect(state.kind === 'repository' && state.repository).toMatchObject({
      upstream: 'origin/main',
      ahead: 1,
      behind: 0,
      outgoing: [{ subject: 'second' }],
      incoming: [],
    });
    await push(project);
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('second\n');
  });

  it('fetches, counts commits to pull and pulls them', async () => {
    const { remote, project } = cloneWithRemote();
    await push(project);
    const other = path.join(root, 'other');
    git(root, 'clone', '-q', remote, other);
    writeFileSync(path.join(other, 'b.txt'), 'b\n');
    git(other, 'add', '.');
    git(other, 'commit', '-q', '-m', 'from elsewhere');
    git(other, 'push', '-q');

    await fetch(project);
    const state = await repositoryState(project);
    expect(state.kind === 'repository' && state.repository).toMatchObject({
      behind: 1,
      outgoing: [],
      incoming: [{ subject: 'from elsewhere', author: 'Test' }],
    });
    await pull(project);
    expect(git(project, 'log', '-1', '--format=%s')).toBe('from elsewhere\n');
  });

  it('says why a push cannot go anywhere', async () => {
    const project = folder('alone');
    git(project, 'init', '-q', '-b', 'main');
    git(project, 'commit', '-q', '--allow-empty', '-m', 'x');
    await expect(push(project)).rejects.toThrow('no remote');
    await expect(pull(project)).rejects.toThrow('tracks no remote');
  });

  it("passes on git's own words when the remote refuses", async () => {
    const { project } = cloneWithRemote();
    git(project, 'remote', 'set-url', 'origin', path.join(root, 'missing.git'));
    await expect(push(project)).rejects.toThrow(/missing\.git/);
  });
});

describe('gitignore input', () => {
  it('lists two levels, folders marked, without .git', async () => {
    const project = folder('p');
    mkdirSync(path.join(project, '.git'));
    mkdirSync(path.join(project, 'src'));
    writeFileSync(path.join(project, 'package.json'), '{}');
    writeFileSync(path.join(project, 'src', 'index.ts'), '');
    expect(await gitignoreInput(project)).toBe('package.json\nsrc/\n  src/index.ts');
  });
});

describe('history', () => {
  it('pages through the log from HEAD', async () => {
    const project = folder('long');
    git(project, 'init', '-q', '-b', 'main');
    for (let index = 1; index <= 3; index++) {
      git(project, 'commit', '-q', '--allow-empty', '-m', `c${index}`);
    }
    expect((await history(project, 0)).map((commit) => commit.subject)).toEqual(['c3', 'c2', 'c1']);
    expect((await history(project, 2)).map((commit) => commit.subject)).toEqual(['c1']);
    expect(await history(folder('empty'), 0)).toEqual([]);
  });
});
