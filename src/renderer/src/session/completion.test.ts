import { describe, expect, it } from 'vitest';
import { applyCompletion, filterSuggestions, findCompletionToken } from './completion';

describe('findCompletionToken', () => {
  it('finds a file mention anywhere', () => {
    expect(findCompletionToken('look at @src/a', 14)).toEqual({
      kind: 'file',
      query: 'src/a',
      start: 8,
    });
  });

  it('ignores e-mail addresses', () => {
    expect(findCompletionToken('me@example.com', 14)).toBeNull();
  });

  it('finds a command only at the start', () => {
    expect(findCompletionToken('/rev', 4)).toEqual({ kind: 'command', query: 'rev', start: 0 });
    expect(findCompletionToken('see /rev', 8)).toBeNull();
  });

  it('stops after a space', () => {
    expect(findCompletionToken('@a.ts done', 10)).toBeNull();
  });
});

describe('filterSuggestions', () => {
  it('puts prefix matches first and limits the list', () => {
    expect(filterSuggestions(['xrev', 'review'], 'rev')).toEqual(['review', 'xrev']);
    expect(
      filterSuggestions(
        Array.from({ length: 20 }, (_, i) => `a${i}`),
        'a',
      ),
    ).toHaveLength(8);
  });
});

describe('applyCompletion', () => {
  it('replaces the token and moves the caret', () => {
    const text = 'see @sr now';
    const token = { kind: 'file', query: 'sr', start: 4 } as const;
    expect(applyCompletion(text, 7, token, 'src/a.ts')).toEqual({
      text: 'see @src/a.ts  now',
      caret: 14,
    });
  });
});
