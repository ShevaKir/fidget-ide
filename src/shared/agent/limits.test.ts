import { describe, expect, it } from 'vitest';
import type { RateLimitWindow } from './events';
import { currentLimit, limitWarning, mergeLimits } from './limits';

const now = Date.parse('2026-11-13T12:00:00Z');
const fiveHour = (percent: number, resetsAt: string | null = '2026-11-13T15:00:00Z') =>
  ({ id: 'five_hour', percent, resetsAt }) satisfies RateLimitWindow;
const sevenDay = (percent: number, resetsAt: string | null = '2026-11-18T00:00:00Z') =>
  ({ id: 'seven_day', percent, resetsAt }) satisfies RateLimitWindow;

describe('limits', () => {
  it('keeps the window a report left out', () => {
    expect(mergeLimits([fiveHour(10), sevenDay(40)], [fiveHour(30)])).toEqual([
      fiveHour(30),
      sevenDay(40),
    ]);
  });

  it('starts a window from zero after its reset time', () => {
    expect(currentLimit(fiveHour(90, '2026-11-13T11:00:00Z'), now)).toEqual(fiveHour(0, null));
    expect(currentLimit(fiveHour(90), now)).toEqual(fiveHour(90));
    expect(currentLimit(fiveHour(90, null), now)).toEqual(fiveHour(90, null));
  });

  it('warns from 80% about the fullest window', () => {
    expect(limitWarning([fiveHour(79), sevenDay(50)], now)).toBeNull();
    expect(limitWarning([fiveHour(85), sevenDay(92)], now)).toEqual(sevenDay(92));
    expect(limitWarning([fiveHour(95, '2026-11-13T11:00:00Z')], now)).toBeNull();
  });
});
