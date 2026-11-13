import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { shortenHome } from './shorten-home';

describe('shortenHome', () => {
  it('replaces the home folder with ~', () => {
    expect(shortenHome('/Users/me/.claude/CLAUDE.md', '/Users/me', path.posix)).toBe(
      '~/.claude/CLAUDE.md',
    );
    expect(shortenHome('C:\\Users\\me\\.claude\\x.md', 'C:\\Users\\me', path.win32)).toBe(
      '~\\.claude\\x.md',
    );
  });

  it('keeps paths outside home', () => {
    expect(shortenHome('/Users/other/a.md', '/Users/me', path.posix)).toBe('/Users/other/a.md');
    expect(shortenHome('/Users/me', '/Users/me', path.posix)).toBe('/Users/me');
  });
});
