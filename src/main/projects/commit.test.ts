import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commitDetails, commitFileVersions, commitText, parseNumstatZ } from './commit';

let root: string;

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

function commit(message: string): string {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD').trim();
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'fidget-commit-')));
  for (const [key, value] of Object.entries({
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  })) {
    vi.stubEnv(key, value);
  }
  git('init', '-q', '-b', 'main');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('parseNumstatZ', () => {
  it('reads counts, binary files and renames', () => {
    expect(parseNumstatZ('3\t1\tsrc/a.ts\0-\t-\tlogo.png\0' + '0\t0\t\0old.md\0new.md\0')).toEqual([
      { path: 'src/a.ts', added: 3, removed: 1 },
      { path: 'logo.png', added: null, removed: null },
      { path: 'new.md', oldPath: 'old.md', added: 0, removed: 0 },
    ]);
  });
});

describe('a commit', () => {
  it('opens the first commit, which has no parent', async () => {
    writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\n');
    const hash = commit('first\n\nThe body line.');
    const details = await commitDetails(root, hash.slice(0, 7));
    expect(details).toMatchObject({
      hash,
      subject: 'first',
      body: 'The body line.',
      author: 'Test',
      parents: [],
      files: [{ path: 'a.txt', added: 2, removed: 0 }],
    });
    expect(await commitFileVersions(root, hash, 'a.txt')).toEqual({
      kind: 'text',
      head: null,
      current: 'one\ntwo\n',
    });
    expect(await commitText(root, hash)).toContain('The first commit of the repository.');
  });

  it('shows exactly what one commit changed, not the working copy', async () => {
    writeFileSync(path.join(root, 'a.txt'), 'one\n');
    commit('first');
    writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\n');
    const second = commit('second');
    writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\nthree\n');
    commit('third');
    writeFileSync(path.join(root, 'a.txt'), 'dirty\n');

    expect((await commitDetails(root, second)).files).toEqual([
      { path: 'a.txt', added: 1, removed: 0 },
    ]);
    expect(await commitFileVersions(root, second, 'a.txt')).toEqual({
      kind: 'text',
      head: 'one\n',
      current: 'one\ntwo\n',
    });
  });

  it('follows a rename to the old version', async () => {
    writeFileSync(path.join(root, 'old.md'), 'same text\n'.repeat(5));
    commit('first');
    git('mv', 'old.md', 'new.md');
    const hash = commit('rename');
    const [file] = (await commitDetails(root, hash)).files;
    expect(file).toEqual({ path: 'new.md', oldPath: 'old.md', added: 0, removed: 0 });
    const versions = await commitFileVersions(root, hash, 'new.md', 'old.md');
    expect(versions).toEqual({
      kind: 'text',
      head: 'same text\n'.repeat(5),
      current: 'same text\n'.repeat(5),
    });
  });

  it('compares a merge with its first parent', async () => {
    writeFileSync(path.join(root, 'a.txt'), 'base\n');
    commit('base');
    git('checkout', '-q', '-b', 'side');
    writeFileSync(path.join(root, 'b.txt'), 'side\n');
    commit('side');
    git('checkout', '-q', 'main');
    writeFileSync(path.join(root, 'a.txt'), 'main\n');
    commit('main');
    git('merge', '-q', '--no-ff', '-m', 'merge side', 'side');
    const merge = git('rev-parse', 'HEAD').trim();
    const details = await commitDetails(root, merge);
    expect(details.parents).toHaveLength(2);
    expect(details.files).toEqual([{ path: 'b.txt', added: 1, removed: 0 }]);
    expect(await commitText(root, merge)).toContain('A merge');
  });

  it('refuses what is not a hash', async () => {
    await expect(commitDetails(root, '--all')).rejects.toThrow('Not a commit hash');
  });

  it('works from a folder inside the repository', async () => {
    execFileSync('mkdir', ['-p', path.join(root, 'sub')]);
    writeFileSync(path.join(root, 'sub', 'c.txt'), 'c\n');
    const hash = commit('nested');
    const inner = path.join(root, 'sub');
    expect((await commitDetails(inner, hash)).files[0]?.path).toBe('sub/c.txt');
    expect(await commitFileVersions(inner, hash, 'sub/c.txt')).toMatchObject({ current: 'c\n' });
  });
});
