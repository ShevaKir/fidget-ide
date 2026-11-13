import { describe, expect, it } from 'vitest';
import { formatAgo, formatCost, formatResetTime, formatTokens } from './format';

describe('formatTokens', () => {
  it('shortens large numbers', () => {
    expect(formatTokens(84000, 'en')).toBe('84K');
    expect(formatTokens(1000000, 'en')).toBe('1M');
    expect(formatTokens(950, 'en')).toBe('950');
  });
});

describe('formatCost', () => {
  it('uses cents for normal amounts', () => {
    expect(formatCost(0.84, 'en')).toBe('$0.84');
    expect(formatCost(0, 'en')).toBe('$0.00');
  });

  it('keeps small amounts visible', () => {
    expect(formatCost(0.00426763, 'en')).toBe('$0.0043');
  });
});

describe('limit times', () => {
  const now = new Date(2026, 10, 13, 12, 0).getTime();

  it('shows only the time for a reset today and the weekday later', () => {
    expect(formatResetTime(new Date(2026, 10, 13, 17, 30).toISOString(), now, 'en')).toBe(
      '05:30 PM',
    );
    expect(formatResetTime(new Date(2026, 10, 18, 0, 0).toISOString(), now, 'en')).toBe(
      'Wed 12:00 AM',
    );
  });

  it('says how long ago the limits were updated', () => {
    const ago = (ms: number) => formatAgo(new Date(now - ms).toISOString(), now, 'en');
    expect(ago(20_000)).toBeNull();
    expect(ago(5 * 60_000)).toBe('5 minutes ago');
    expect(ago(3 * 3_600_000)).toBe('3 hours ago');
    expect(ago(30 * 3_600_000)).toBe('yesterday');
  });
});
