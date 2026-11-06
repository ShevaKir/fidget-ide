import { describe, expect, it } from 'vitest';
import { formatCost, formatTokens } from './format';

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
