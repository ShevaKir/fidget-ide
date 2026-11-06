import { describe, expect, it } from 'vitest';
import { parseClaudeVersion } from './claude-detect';

describe('parseClaudeVersion', () => {
  it('reads the version from CLI output', () => {
    expect(parseClaudeVersion('2.1.318 (Claude Code)')).toBe('2.1.318');
    expect(parseClaudeVersion('3.0.0-beta.1')).toBe('3.0.0-beta.1');
  });

  it('returns null for unknown output', () => {
    expect(parseClaudeVersion('command failed')).toBeNull();
  });
});
