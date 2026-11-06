import { beforeEach, describe, expect, it } from 'vitest';
import { useLayout } from './layout';

const initial = useLayout.getState();

beforeEach(() => useLayout.setState(initial, true));

describe('tool windows', () => {
  it('opens several windows on one side and closes them', () => {
    const { toggleTool } = useLayout.getState();
    toggleTool('right', 'git');
    expect(useLayout.getState().openTools.right).toEqual(['inspector', 'git']);
    toggleTool('right', 'inspector');
    toggleTool('right', 'git');
    expect(useLayout.getState().openTools.right).toEqual([]);
  });
});

describe('center tabs', () => {
  it('does not duplicate a tab and activates it', () => {
    const { openTab } = useLayout.getState();
    openTab({ id: 'kit', kind: 'kit' });
    openTab({ id: 'kit', kind: 'kit' });
    expect(useLayout.getState().tabs).toHaveLength(2);
    expect(useLayout.getState().activeTabId).toBe('kit');
  });

  it('activates a neighbour after closing the active tab', () => {
    const { openTab, closeTab } = useLayout.getState();
    openTab({ id: 'kit', kind: 'kit' });
    closeTab('kit');
    expect(useLayout.getState().activeTabId).toBe('welcome');
    closeTab('welcome');
    expect(useLayout.getState().activeTabId).toBe('');
  });
});
