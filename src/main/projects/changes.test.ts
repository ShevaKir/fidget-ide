import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiffHunk } from '../../shared/files';

vi.mock('electron', () => ({ shell: { trashItem: vi.fn() } }));

const {
  fileVersions,
  listChanges,
  parseHunks,
  parseNumstat,
  pendingHunks,
  revertFile,
  revertHunk,
  stageFiles,
  unstageFiles,
  commitStaged,
} = await import('./changes');

let repo: string;

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
}

function read(file: string): string {
  return readFileSync(path.join(repo, file), 'utf8');
}

const TEN = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join('\n') + '\n';

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'fidget-changes-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'core.autocrlf', 'false');
  write('a.txt', TEN);
  write('gone.txt', 'bye\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('parsers', () => {
  it('reads numstat records, binary counts included', () => {
    const counts = parseNumstat('3\t1\tsrc/a.ts\0-\t-\timg.png\0');
    expect(counts.get('src/a.ts')).toEqual({ added: 3, removed: 1 });
    expect(counts.get('img.png')).toEqual({ added: -1, removed: -1 });
  });

  it('splits a diff into hunks without file headers', () => {
    const hunks = parseHunks(
      [
        'diff --git a/a b/a',
        '--- a/a',
        '+++ b/a',
        '@@ -1,2 +1,2 @@ intro',
        ' same',
        '-old',
        '+new',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
    expect(hunks).toEqual([
      {
        header: '@@ -1,2 +1,2 @@ intro',
        oldStart: 1,
        oldLines: 2,
        newStart: 1,
        newLines: 2,
        lines: [' same', '-old', '+new', '\\ No newline at end of file'],
      },
    ]);
  });
});

describe('changes against git', () => {
  it('lists modified, new and deleted files with counts and review state', async () => {
    write('a.txt', TEN.replace('line 2', 'two'));
    write('new/b.txt', 'x\ny\n');
    rmSync(path.join(repo, 'gone.txt'));
    const files = await listChanges(repo);
    expect(files).toEqual([
      {
        path: 'a.txt',
        status: 'modified',
        added: 1,
        removed: 1,
        pending: true,
        staged: false,
        binary: false,
        stagedCounts: { added: 0, removed: 0 },
        pendingCounts: { added: 1, removed: 1 },
      },
      {
        path: 'gone.txt',
        status: 'deleted',
        added: 0,
        removed: 1,
        pending: true,
        staged: false,
        binary: false,
        stagedCounts: { added: 0, removed: 0 },
        pendingCounts: { added: 0, removed: 1 },
      },
      {
        path: 'new/b.txt',
        status: 'untracked',
        added: 2,
        removed: 0,
        pending: true,
        staged: false,
        binary: false,
        stagedCounts: { added: 0, removed: 0 },
        pendingCounts: { added: 2, removed: 0 },
      },
    ]);
  });

  it('keeps a staged file in the list, no longer pending', async () => {
    write('a.txt', TEN.replace('line 2', 'two'));
    git('add', 'a.txt');
    const [file] = (await listChanges(repo)) ?? [];
    expect(file).toMatchObject({ path: 'a.txt', pending: false, staged: true, added: 1 });
    expect(await pendingHunks(repo, 'a.txt')).toEqual([]);
  });

  it('cuts paths to a project inside the repository', async () => {
    write('sub/c.txt', 'c\n');
    git('add', '.');
    git('commit', '-q', '-m', 'sub');
    write('sub/c.txt', 'c\nd\n');
    write('a.txt', 'outside\n');
    const files = await listChanges(path.join(repo, 'sub'));
    expect(files?.map((file) => file.path)).toEqual(['c.txt']);
    expect(files?.[0]).toMatchObject({ added: 1, removed: 0 });
  });

  it('returns null outside a repository', async () => {
    const plain = mkdtempSync(path.join(tmpdir(), 'fidget-plain-'));
    try {
      expect(await listChanges(plain)).toBeNull();
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });

  it('gives a new file as one added hunk', async () => {
    write('n.txt', 'a\nb');
    expect(await pendingHunks(repo, 'n.txt')).toEqual([
      {
        header: '@@ -0,0 +1,2 @@',
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 2,
        lines: ['+a', '+b', '\\ No newline at end of file'],
      },
    ]);
  });

  it('reverts one hunk and leaves the others', async () => {
    write('a.txt', TEN.replace('line 1\n', 'first\n').replace('line 10', 'last'));
    const [first, second] = (await pendingHunks(repo, 'a.txt')) ?? [];
    expect(first).toBeDefined();
    await revertHunk(repo, 'a.txt', second as DiffHunk);
    expect(read('a.txt')).toBe(TEN.replace('line 1\n', 'first\n'));
  });

  it('refuses a hunk that no longer matches the file', async () => {
    write('a.txt', TEN.replace('line 5', 'five'));
    const [hunk] = (await pendingHunks(repo, 'a.txt')) ?? [];
    write('a.txt', TEN.replace('line 5', 'FIVE'));
    await expect(revertHunk(repo, 'a.txt', hunk as DiffHunk)).rejects.toThrow(/changed/);
    expect(read('a.txt')).toBe(TEN.replace('line 5', 'FIVE'));
  });

  it('reverts a file to the index, keeping what the user staged', async () => {
    write('a.txt', TEN.replace('line 2', 'accepted'));
    git('add', 'a.txt');
    write('a.txt', TEN.replace('line 2', 'accepted').replace('line 9', 'later'));
    expect(await revertFile(repo, 'a.txt')).toBe(true);
    expect(read('a.txt')).toBe(TEN.replace('line 2', 'accepted'));
  });

  it('leaves a file git does not know to the caller', async () => {
    write('n.txt', 'new\n');
    expect(await revertFile(repo, 'n.txt')).toBe(false);
    expect(read('n.txt')).toBe('new\n');
  });

  it('gives both sides for the full diff', async () => {
    write('a.txt', 'changed\n');
    expect(await fileVersions(repo, 'a.txt')).toEqual({
      kind: 'text',
      head: TEN,
      current: 'changed\n',
    });
    rmSync(path.join(repo, 'gone.txt'));
    expect(await fileVersions(repo, 'gone.txt')).toEqual({
      kind: 'text',
      head: 'bye\n',
      current: null,
    });
  });

  it('refuses paths outside the project', async () => {
    await expect(revertFile(repo, '../x')).rejects.toThrow(/outside/);
  });
});

describe('commit from the Changes window', () => {
  it('counts the staged and the unstaged part of a file apart', async () => {
    write('a.txt', TEN.replace('line 1', 'one'));
    git('add', 'a.txt');
    write('a.txt', TEN.replace('line 1', 'one').replace('line 9', 'nine').replace('line 10\n', ''));
    const [file] = (await listChanges(repo)) ?? [];
    expect(file).toMatchObject({
      staged: true,
      pending: true,
      added: 2,
      removed: 3,
      stagedCounts: { added: 1, removed: 1 },
      pendingCounts: { added: 1, removed: 2 },
    });
  });

  it('stages and unstages files, deletions and new files included', async () => {
    write('a.txt', 'changed\n');
    write('new.txt', 'fresh\n');
    rmSync(path.join(repo, 'gone.txt'));
    await stageFiles(repo, ['a.txt', 'new.txt', 'gone.txt']);
    expect(git('diff', '--cached', '--name-status')).toBe('M\ta.txt\nD\tgone.txt\nA\tnew.txt\n');
    await unstageFiles(repo, ['a.txt', 'gone.txt']);
    expect(git('diff', '--cached', '--name-status')).toBe('A\tnew.txt\n');
    expect(read('a.txt')).toBe('changed\n');
  });

  it('commits only the index, with the message as given', async () => {
    write('a.txt', 'changed\n');
    write('new.txt', 'fresh\n');
    await stageFiles(repo, ['new.txt']);
    await commitStaged(repo, 'feat: add "new" file\n\nWith a body; $HOME stays as is.');
    expect(git('log', '-1', '--format=%B').trim()).toBe(
      'feat: add "new" file\n\nWith a body; $HOME stays as is.',
    );
    expect(git('show', '--name-only', '--format=', 'HEAD')).toBe('new.txt\n');
    expect(git('status', '--porcelain')).toBe(' M a.txt\n');
  });

  it('refuses an empty message', async () => {
    await stageFiles(repo, ['a.txt']);
    await expect(commitStaged(repo, '  \n')).rejects.toThrow('empty');
  });

  it('unstages in a repository without commits', async () => {
    const fresh = mkdtempSync(path.join(tmpdir(), 'fidget-fresh-'));
    execFileSync('git', ['init', '-q'], { cwd: fresh });
    writeFileSync(path.join(fresh, 'x.txt'), 'x\n');
    await stageFiles(fresh, ['x.txt']);
    await unstageFiles(fresh, ['x.txt']);
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: fresh, encoding: 'utf8' })).toBe(
      '?? x.txt\n',
    );
    rmSync(fresh, { recursive: true, force: true });
  });

  it('refuses paths outside the project', async () => {
    await expect(stageFiles(repo, ['../outside.txt'])).rejects.toThrow();
  });
});

describe('index lock', () => {
  it('waits for another git process holding index.lock', async () => {
    write('a.txt', 'changed\n');
    const lock = path.join(repo, '.git', 'index.lock');
    writeFileSync(lock, '');
    setTimeout(() => rmSync(lock, { force: true }), 300);
    await stageFiles(repo, ['a.txt']);
    expect(git('diff', '--cached', '--name-only')).toBe('a.txt\n');
  });
});
