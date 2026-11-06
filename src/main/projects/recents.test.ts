import { describe, expect, it } from 'vitest';
import { removeRecent, touchRecent } from './recents';

describe('touchRecent', () => {
  it('moves an existing project to the top without duplicates', () => {
    const recents = [
      { path: '/a', lastOpenedAt: 1 },
      { path: '/b', lastOpenedAt: 2 },
    ];
    expect(touchRecent(recents, '/b', 3)).toEqual([
      { path: '/b', lastOpenedAt: 3 },
      { path: '/a', lastOpenedAt: 1 },
    ]);
  });

  it('keeps at most 20 projects', () => {
    let recents = touchRecent([], '/0', 0);
    for (let index = 1; index < 25; index++) recents = touchRecent(recents, `/${index}`, index);
    expect(recents).toHaveLength(20);
    expect(recents[0]?.path).toBe('/24');
  });
});

describe('removeRecent', () => {
  it('removes only the given project', () => {
    const recents = [{ path: '/a', lastOpenedAt: 1 }];
    expect(removeRecent(recents, '/b')).toEqual(recents);
    expect(removeRecent(recents, '/a')).toEqual([]);
  });
});
