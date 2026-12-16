import { describe, expect, it } from 'vitest';
import { findAll } from './find';

describe('findAll', () => {
  it('finds every match, ignoring case by default', () => {
    expect(findAll('Foo foo FOO', 'foo', false)).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
      { start: 8, end: 11 },
    ]);
  });

  it('matches case when asked', () => {
    expect(findAll('Foo foo FOO', 'foo', true)).toEqual([{ start: 4, end: 7 }]);
  });

  it('takes the query literally', () => {
    expect(findAll('a.b axb (c)', 'a.b', false)).toEqual([{ start: 0, end: 3 }]);
    expect(findAll('a.b axb (c)', '(c)', false)).toEqual([{ start: 8, end: 11 }]);
  });

  it('keeps offsets where lowercase changes the length', () => {
    expect(findAll('İx x', 'x', false)).toEqual([
      { start: 1, end: 2 },
      { start: 3, end: 4 },
    ]);
  });

  it('stops at the limit and finds nothing for an empty query', () => {
    expect(findAll('aaaa', 'a', false, 2)).toHaveLength(2);
    expect(findAll('aaaa', '', false)).toEqual([]);
  });
});
