import { describe, expect, it } from 'vitest';
import {
  applyCompletion,
  filterSuggestions,
  findCompletionToken,
  insertText,
  replaceDictated,
} from './completion';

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

describe('insertText', () => {
  it('keeps the inserted words apart from the text around the caret', () => {
    expect(insertText('', 0, 'Fix it.')).toEqual({ text: 'Fix it. ', caret: 8 });
    expect(insertText('Look here', 4, 'right')).toEqual({ text: 'Look right here', caret: 11 });
    expect(insertText('Look ', 5, 'here')).toEqual({ text: 'Look here ', caret: 10 });
  });
});

describe('replaceDictated', () => {
  it('puts each version of the words in place of the one before', () => {
    const first = replaceDictated('ab cd', { at: 2, inserted: '' }, 'my');
    expect(first.text).toBe('ab my cd');
    const second = replaceDictated(first.text, first.span, 'my name');
    expect(second).toMatchObject({ text: 'ab my name cd', caret: 11 });
  });

  it('finds the words after the draft changed before them', () => {
    const first = replaceDictated('', { at: 0, inserted: '' }, 'my');
    expect(replaceDictated(`@a.ts ${first.text}`, first.span, 'your').text).toBe('@a.ts your ');
  });

  it('adds to the end when the words are gone', () => {
    expect(replaceDictated('new', { at: 0, inserted: 'old ' }, 'words').text).toBe('new words ');
  });
});
