import { describe, expect, it } from 'vitest';
import { parseLineChanges } from './git';

describe('line changes from git diff -U0', () => {
  it('tells added, modified and deleted lines apart', () => {
    const diff = [
      'diff --git a/a.ts b/a.ts',
      '@@ -0,0 +1,2 @@',
      '+one',
      '+two',
      '@@ -5 +7 @@',
      '-old',
      '+new',
      '@@ -10,3 +12,0 @@ function x() {',
      '-gone',
      '@@ -20,2 +20,4 @@',
    ].join('\n');
    expect(parseLineChanges(diff)).toEqual([
      { kind: 'added', start: 1, end: 2 },
      { kind: 'modified', start: 7, end: 7, old: ['old'] },
      { kind: 'deleted', after: 12, old: ['gone'] },
      { kind: 'modified', start: 20, end: 21, old: [] },
      { kind: 'added', start: 22, end: 23 },
    ]);
  });
});
