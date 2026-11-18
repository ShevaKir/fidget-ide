import { describe, expect, it } from 'vitest';
import { indexStatus, statusOf } from './status';

describe('git status in the tree', () => {
  const index = indexStatus({
    files: {
      'src/main/a.ts': 'modified',
      'src/new.ts': 'untracked',
      'docs/fresh': 'untracked',
      'old.txt': 'deleted',
    },
  });

  it('colors a changed file and every folder above it', () => {
    expect(statusOf(index, 'src/main/a.ts', 'file')).toBe('modified');
    expect(statusOf(index, 'src/main', 'folder')).toBe('modified');
    expect(statusOf(index, 'src', 'folder')).toBe('modified');
    expect(statusOf(index, 'src/other.ts', 'file')).toBeUndefined();
  });

  it('marks everything inside an untracked folder as new', () => {
    expect(statusOf(index, 'docs/fresh', 'folder')).toBe('untracked');
    expect(statusOf(index, 'docs/fresh/deep/x.md', 'file')).toBe('untracked');
    expect(statusOf(index, 'docs', 'folder')).toBe('untracked');
    expect(statusOf(index, 'docs/freshness.md', 'file')).toBeUndefined();
  });

  it('is empty outside a repository', () => {
    expect(statusOf(indexStatus(null), 'a', 'file')).toBeUndefined();
  });
});
