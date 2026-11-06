import { create } from 'zustand';
import type { CenterTab, Layout } from '../../../shared/layout';

export type ToolSide = 'left' | 'right';
export type { CenterTab };

interface LayoutState extends Layout {
  restore(layout: Layout, knownTools: Set<string>): void;
  setPanelLayout(key: string, value: string): void;
  /** Shows only this window on its side, or closes it when it is the only one open. */
  selectTool(side: ToolSide, id: string): void;
  /** Adds or removes this window, leaving the others open. */
  toggleTool(side: ToolSide, id: string): void;
  openTab(tab: CenterTab): void;
  activateTab(id: string): void;
  closeTab(id: string): void;
}

const welcomeTab: CenterTab = { id: 'welcome', kind: 'welcome' };

export const useLayout = create<LayoutState>((set) => ({
  openTools: { left: ['sessions'], right: ['inspector'] },
  panelLayouts: {},
  tabs: [welcomeTab],
  activeTabId: welcomeTab.id,

  restore: (layout, knownTools) =>
    set({
      ...layout,
      openTools: {
        left: layout.openTools.left.filter((id) => knownTools.has(id)),
        right: layout.openTools.right.filter((id) => knownTools.has(id)),
      },
    }),

  setPanelLayout: (key, value) =>
    set((state) => ({ panelLayouts: { ...state.panelLayouts, [key]: value } })),

  selectTool: (side, id) =>
    set((state) => {
      const open = state.openTools[side];
      const onlyThisOpen = open.length === 1 && open[0] === id;
      return { openTools: { ...state.openTools, [side]: onlyThisOpen ? [] : [id] } };
    }),

  toggleTool: (side, id) =>
    set((state) => {
      const open = state.openTools[side];
      const next = open.includes(id) ? open.filter((item) => item !== id) : [...open, id];
      return { openTools: { ...state.openTools, [side]: next } };
    }),

  openTab: (tab) =>
    set((state) => ({
      tabs: state.tabs.some((item) => item.id === tab.id) ? state.tabs : [...state.tabs, tab],
      activeTabId: tab.id,
    })),

  activateTab: (id) => set({ activeTabId: id }),

  closeTab: (id) =>
    set((state) => {
      const index = state.tabs.findIndex((tab) => tab.id === id);
      const tabs = state.tabs.filter((tab) => tab.id !== id);
      if (state.activeTabId !== id) return { tabs };
      const neighbour = tabs[index] ?? tabs[index - 1];
      return { tabs, activeTabId: neighbour?.id ?? '' };
    }),
}));

const SAVE_DELAY_MS = 200;

function snapshot(): Layout {
  const { openTools, panelLayouts, tabs, activeTabId } = useLayout.getState();
  // The dev-only UI kit tab must not survive into the next launch.
  const savedTabs = tabs.filter((tab) => tab.kind !== 'kit');
  const activeSaved = savedTabs.some((tab) => tab.id === activeTabId);
  return {
    openTools,
    panelLayouts,
    tabs: savedTabs,
    activeTabId: activeSaved ? activeTabId : (savedTabs[0]?.id ?? ''),
  };
}

/** Saves the layout after changes and when the window closes. Returns a disconnect function. */
export function connectLayoutPersistence(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    window.fidget.saveLayout(snapshot());
  };
  const unsubscribe = useLayout.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  });
  window.addEventListener('pagehide', save);
  return () => {
    clearTimeout(timer);
    unsubscribe();
    window.removeEventListener('pagehide', save);
  };
}

/** Adapts saved panel sizes to the storage interface of react-resizable-panels. */
export const panelLayoutStorage = {
  getItem: (key: string) => useLayout.getState().panelLayouts[key] ?? null,
  setItem: (key: string, value: string) => useLayout.getState().setPanelLayout(key, value),
};
