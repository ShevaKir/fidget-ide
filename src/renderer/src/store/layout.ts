import { create } from 'zustand';
import type { CenterTab, Layout, ToolPlacement } from '../../../shared/layout';
import { moveTool, sideOf } from '../shell/placement';

export type ToolSide = 'left' | 'right';
export type { CenterTab };

interface LayoutState extends Layout {
  /** The session the Agent overview follows while a file tab is active. */
  lastSessionTabId: string;
  /** The temporary file tab the next opened file replaces (D-105). */
  previewTabId: string;
  /** Which side each tool window sits on, in order; the same in every project (D-116). */
  toolPlacement: ToolPlacement;
  /** Takes a placement from the save or from another window; open windows follow it. */
  setToolPlacement(placement: ToolPlacement): void;
  /** Moves a window to `index` of a side and saves; an open window stays open there. */
  moveTool(id: string, side: ToolSide, index: number): void;
  restore(layout: Layout, knownTools: Record<ToolSide, Set<string>>): void;
  setPanelLayout(key: string, value: string): void;
  /** Shows only this window on its side, or closes it when it is the only one open. */
  selectTool(side: ToolSide, id: string): void;
  /** Adds or removes this window, leaving the others open. */
  toggleTool(side: ToolSide, id: string): void;
  openTab(tab: CenterTab): void;
  /** Opens in the temporary tab, or activates the tab if it is already open. */
  openPreview(tab: CenterTab): void;
  /** Keeps the temporary tab open, so the next file gets its own. */
  pinTab(id: string): void;
  activateTab(id: string): void;
  closeTab(id: string): void;
  /** Puts another tab in the same place, such as a fresh session after Clear. */
  replaceTab(id: string, tab: CenterTab): void;
}

export const useLayout = create<LayoutState>((set) => ({
  openTools: { left: ['sessions'], right: ['inspector'] },
  panelLayouts: {},
  tabs: [],
  activeTabId: '',
  lastSessionTabId: '',
  previewTabId: '',
  toolPlacement: { left: [], right: [] },

  setToolPlacement: (toolPlacement) =>
    set((state) => ({
      toolPlacement,
      openTools: {
        left: state.openTools.left.filter((id) => toolPlacement.left.includes(id)),
        right: state.openTools.right.filter((id) => toolPlacement.right.includes(id)),
      },
    })),

  moveTool: (id, side, index) => {
    set((state) => {
      const from = sideOf(state.toolPlacement, id);
      const toolPlacement = moveTool(state.toolPlacement, id, side, index);
      if (!from || from === side || !state.openTools[from].includes(id)) {
        return { toolPlacement };
      }
      return {
        toolPlacement,
        openTools: {
          ...state.openTools,
          [from]: state.openTools[from].filter((item) => item !== id),
          [side]: [...state.openTools[side], id],
        },
      };
    });
    window.fidget.setToolPlacement(useLayout.getState().toolPlacement);
  },

  restore: (layout, knownTools) =>
    set({
      openTools: {
        left: layout.openTools.left.filter((id) => knownTools.left.has(id)),
        right: layout.openTools.right.filter((id) => knownTools.right.has(id)),
      },
      panelLayouts: layout.panelLayouts,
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
      ...(tab.kind === 'session' ? { lastSessionTabId: tab.id } : {}),
    })),

  openPreview: (tab) =>
    set((state) => {
      if (state.tabs.some((item) => item.id === tab.id)) return { activeTabId: tab.id };
      const replaced = state.tabs.some((item) => item.id === state.previewTabId);
      return {
        tabs: replaced
          ? state.tabs.map((item) => (item.id === state.previewTabId ? tab : item))
          : [...state.tabs, tab],
        activeTabId: tab.id,
        previewTabId: tab.id,
      };
    }),

  pinTab: (id) => set((state) => (state.previewTabId === id ? { previewTabId: '' } : state)),

  activateTab: (id) =>
    set((state) => {
      const isSession = state.tabs.find((tab) => tab.id === id)?.kind === 'session';
      return { activeTabId: id, ...(isSession ? { lastSessionTabId: id } : {}) };
    }),

  replaceTab: (id, tab) =>
    set((state) => ({
      tabs: state.tabs.map((item) => (item.id === id ? tab : item)),
      activeTabId: state.activeTabId === id ? tab.id : state.activeTabId,
      lastSessionTabId: state.lastSessionTabId === id ? tab.id : state.lastSessionTabId,
    })),

  closeTab: (id) =>
    set((state) => {
      const index = state.tabs.findIndex((tab) => tab.id === id);
      const tabs = state.tabs.filter((tab) => tab.id !== id);
      const previewTabId = state.previewTabId === id ? '' : state.previewTabId;
      const lastSessionTabId =
        state.lastSessionTabId === id
          ? (tabs.findLast((tab) => tab.kind === 'session')?.id ?? '')
          : state.lastSessionTabId;
      if (state.activeTabId !== id) return { tabs, lastSessionTabId, previewTabId };
      const neighbour = tabs[index] ?? tabs[index - 1];
      const activeTabId = neighbour?.id ?? '';
      return {
        tabs,
        activeTabId,
        previewTabId,
        lastSessionTabId: neighbour?.kind === 'session' ? activeTabId : lastSessionTabId,
      };
    }),
}));

const SAVE_DELAY_MS = 200;

function snapshot(): Layout {
  const { openTools, panelLayouts } = useLayout.getState();
  // Session tabs need their process, so a new launch starts from the history instead.
  return { openTools, panelLayouts, tabs: [], activeTabId: '' };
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
