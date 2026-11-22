import { beforeEach, describe, expect, it } from 'vitest';
import { useLayout } from './layout';

const initial = useLayout.getState();

beforeEach(() => useLayout.setState(initial, true));

describe('tool windows', () => {
  it('switches to the selected window', () => {
    useLayout.getState().selectTool('left', 'files');
    expect(useLayout.getState().openTools.left).toEqual(['files']);
  });

  it('closes the window when it is the only one open', () => {
    useLayout.getState().selectTool('left', 'sessions');
    expect(useLayout.getState().openTools.left).toEqual([]);
  });

  it('keeps only the selected window when several are open', () => {
    const { toggleTool, selectTool } = useLayout.getState();
    toggleTool('right', 'git');
    selectTool('right', 'git');
    expect(useLayout.getState().openTools.right).toEqual(['git']);
  });

  it('opens several windows on one side and closes them', () => {
    const { toggleTool } = useLayout.getState();
    toggleTool('right', 'git');
    expect(useLayout.getState().openTools.right).toEqual(['inspector', 'git']);
    toggleTool('right', 'inspector');
    toggleTool('right', 'git');
    expect(useLayout.getState().openTools.right).toEqual([]);
  });
});

describe('restore', () => {
  it('drops tool windows that no longer exist or moved to the other side', () => {
    const { restore } = useLayout.getState();
    restore(
      {
        openTools: { left: ['files', 'removed'], right: ['changes'] },
        panelLayouts: {},
        tabs: [],
        activeTabId: '',
      },
      { left: new Set(['files', 'changes']), right: new Set() },
    );
    expect(useLayout.getState().openTools).toEqual({ left: ['files'], right: [] });
  });
});

describe('center tabs', () => {
  it('does not duplicate a tab and activates it', () => {
    const { openTab } = useLayout.getState();
    openTab({ id: 'kit', kind: 'kit' });
    openTab({ id: 'kit', kind: 'kit' });
    expect(useLayout.getState().tabs).toHaveLength(1);
    expect(useLayout.getState().activeTabId).toBe('kit');
  });

  it('activates a neighbour after closing the active tab', () => {
    const { openTab, closeTab } = useLayout.getState();
    openTab({ id: 'one', kind: 'session' });
    openTab({ id: 'two', kind: 'session' });
    closeTab('two');
    expect(useLayout.getState().activeTabId).toBe('one');
    closeTab('one');
    expect(useLayout.getState().activeTabId).toBe('');
  });

  it('replaces a tab in place and keeps it active', () => {
    const { openTab, replaceTab } = useLayout.getState();
    openTab({ id: 's1', kind: 'session' });
    openTab({ id: 's2', kind: 'session' });
    openTab({ id: 's1', kind: 'session' });
    replaceTab('s1', { id: 's3', kind: 'session' });
    const state = useLayout.getState();
    expect(state.tabs.map((tab) => tab.id)).toEqual(['s3', 's2']);
    expect(state.activeTabId).toBe('s3');
    expect(state.lastSessionTabId).toBe('s3');
  });
});
