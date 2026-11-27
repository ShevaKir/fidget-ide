import { describe, expect, it } from 'vitest';
import { PendingRequests } from './pending';

describe('PendingRequests', () => {
  it('counts requests across sessions and names the oldest one', () => {
    const pending = new PendingRequests();
    pending.add('a', 'r1');
    pending.add('b', 'r2');
    pending.add('a', 'r3');
    expect(pending.count()).toBe(3);
    expect(pending.oldestSession()).toBe('a');

    pending.remove('a', 'r1');
    pending.remove('a', 'r3');
    expect(pending.count()).toBe(1);
    expect(pending.oldestSession()).toBe('b');
  });

  it('forgets a whole session and ignores unknown requests', () => {
    const pending = new PendingRequests();
    pending.add('a', 'r1');
    pending.remove('a', 'missing');
    pending.remove('other', 'r1');
    expect(pending.count()).toBe(1);
    pending.clearSession('a');
    expect(pending.count()).toBe(0);
    expect(pending.oldestSession()).toBeUndefined();
  });
});
