import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }));

const { commitMessageInput } = await import('./commit-message');

let repo: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'fidget-message-'));
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git('add', '.');
  git('commit', '-q', '-m', 'feat: first');
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('commitMessageInput', () => {
  it('gives the staged diff only, with recent subjects', async () => {
    writeFileSync(path.join(repo, 'a.txt'), 'two\n');
    writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    git('add', 'b.txt');
    const input = await commitMessageInput(repo);
    expect(input).toContain('+b');
    expect(input).not.toContain('+two');
    expect(input).toContain('Recent subjects:\nfeat: first');
  });

  it('gives every change and new file names when nothing is staged', async () => {
    writeFileSync(path.join(repo, 'a.txt'), 'two\n');
    writeFileSync(path.join(repo, 'new.txt'), 'n\n');
    const input = await commitMessageInput(repo);
    expect(input).toContain('+two');
    expect(input).toContain('New files:\nnew.txt');
  });

  it('cuts a big diff', async () => {
    writeFileSync(path.join(repo, 'a.txt'), 'x'.repeat(20_000) + '\n');
    git('add', '.');
    const input = await commitMessageInput(repo);
    expect(input).toContain('[diff cut]');
    expect(input.length).toBeLessThan(9000);
  });
});
