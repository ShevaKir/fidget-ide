import { describe, expect, it } from 'vitest';
import { commitPrompt } from './commitPrompt';

describe('commitPrompt', () => {
  it('names the ticked files', () => {
    expect(commitPrompt(['notes.md', 'src/a.ts'], '')).toBe('Commit only: notes.md, src/a.ts.');
  });

  it('commits everything when nothing is ticked', () => {
    expect(commitPrompt([], '  ')).toBe('Commit all changes.');
  });

  it('passes the message the user wrote', () => {
    expect(commitPrompt(['a.ts'], ' fix: typo\n')).toBe('Commit only: a.ts. Message: fix: typo');
  });
});
