import { create } from 'zustand';

export type ToolSide = 'left' | 'right';

export interface CenterTab {
  id: string;
  kind: 'welcome' | 'kit';
}

interface LayoutState {
  openTools: Record<ToolSide, string[]>;
  tabs: CenterTab[];
  activeTabId: string;
  toggleTool(side: ToolSide, id: string): void;
  openTab(tab: CenterTab): void;
  activateTab(id: string): void;
  closeTab(id: string): void;
}

const welcomeTab: CenterTab = { id: 'welcome', kind: 'welcome' };

export const useLayout = create<LayoutState>((set) => ({
  openTools: { left: ['sessions'], right: ['inspector'] },
  tabs: [welcomeTab],
  activeTabId: welcomeTab.id,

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
