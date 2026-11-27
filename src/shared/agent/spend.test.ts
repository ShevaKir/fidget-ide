import { describe, expect, it } from 'vitest';
import { addSpend, localDay, SessionCosts, spendToday } from './spend';

describe('daily spend', () => {
  const morning = new Date(2026, 10, 28, 9, 0);
  const evening = new Date(2026, 10, 28, 21, 0);
  const tomorrow = new Date(2026, 10, 29, 0, 5);

  it('names the local day', () => {
    expect(localDay(morning)).toBe('2026-11-28');
  });

  it('adds within a day and starts over the next one', () => {
    const first = addSpend(null, 0.5, morning);
    const second = addSpend(first, 0.25, evening);
    expect(spendToday(second, evening)).toBe(0.75);
    expect(spendToday(second, tomorrow)).toBe(0);
    expect(addSpend(second, 0.1, tomorrow)).toEqual({ day: '2026-11-29', costUsd: 0.1 });
  });
});

describe('SessionCosts', () => {
  it('counts only the growth of a running total', () => {
    const costs = new SessionCosts();
    costs.start('a', 0);
    expect(costs.report('a', 0.2)).toBeCloseTo(0.2);
    expect(costs.report('a', 0.2)).toBe(0);
    expect(costs.report('a', 0.5)).toBeCloseTo(0.3);
  });

  it('does not count the old total of a resumed session', () => {
    const costs = new SessionCosts();
    costs.start('a', 1.5);
    expect(costs.report('a', 1.6)).toBeCloseTo(0.1);
  });

  it('keeps the last total when the same session starts again', () => {
    const costs = new SessionCosts();
    costs.start('a', 0);
    costs.report('a', 0.4);
    costs.start('a', 0);
    expect(costs.report('a', 0.4)).toBe(0);
  });

  it('never counts a drop as negative spending', () => {
    const costs = new SessionCosts();
    costs.start('a', 0);
    costs.report('a', 0.4);
    expect(costs.report('a', 0.1)).toBe(0);
    expect(costs.report('a', 0.3)).toBeCloseTo(0.2);
  });
});
