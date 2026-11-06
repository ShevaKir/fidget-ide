import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findExecutable } from './find-executable';

const directory = mkdtempSync(path.join(tmpdir(), 'fidget-find-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function createFile(name: string, mode: number): void {
  const file = path.join(directory, name);
  writeFileSync(file, '');
  chmodSync(file, mode);
}

describe.skipIf(process.platform === 'win32')('findExecutable on POSIX', () => {
  it('finds an executable on PATH', () => {
    createFile('tool', 0o755);
    const pathValue = `/does/not/exist:${directory}`;
    expect(findExecutable('tool', { pathValue, platform: 'darwin' })).toBe(
      path.join(directory, 'tool'),
    );
  });

  it('skips files without the execute bit', () => {
    createFile('plain', 0o644);
    expect(findExecutable('plain', { pathValue: directory, platform: 'linux' })).toBeNull();
  });

  it('skips directories', () => {
    expect(findExecutable('.', { pathValue: directory, platform: 'linux' })).toBeNull();
  });
});

describe('findExecutable', () => {
  it('returns null without PATH', () => {
    expect(findExecutable('tool', { pathValue: undefined, platform: 'linux' })).toBeNull();
  });
});
