import { describe, expect, it } from 'vitest';
import { parseLayout } from './layout';

const valid = {
  openTools: { left: ['sessions'], right: [] },
  panelLayouts: { columns: '{"center":70}' },
  tabs: [{ id: 'welcome', kind: 'welcome' }],
  activeTabId: 'welcome',
};

describe('parseLayout', () => {
  it('accepts a saved layout', () => {
    expect(parseLayout(valid)).toEqual(valid);
  });

  it('rejects missing or outdated data', () => {
    expect(parseLayout(undefined)).toBeNull();
    expect(parseLayout({ openTools: {} })).toBeNull();
    expect(parseLayout({ ...valid, tabs: [{ id: 'a', kind: 'unknown' }] })).toBeNull();
  });
});
