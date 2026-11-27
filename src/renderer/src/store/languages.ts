import { create } from 'zustand';
import type { LanguageStats } from '../../../shared/files';
import { useTree } from './tree';

/** A burst of edits by the agent counts once, after it settles. */
const RECOUNT_DELAY_MS = 3000;

interface LanguagesState {
  /** Undefined until the first count; the last count stays on screen during the next. */
  stats: LanguageStats | undefined;
  refresh(): Promise<void>;
}

export const useLanguages = create<LanguagesState>((set) => ({
  stats: undefined,
  refresh: async () => {
    const stats = await window.fidget.getLanguageStats().catch(() => undefined);
    if (stats) set({ stats });
  },
}));

/**
 * Counts on open, then again once edits settle: git status changes, watched files change,
 * or the agent ends a turn, which also covers folders without git (0.2.8).
 */
export function connectLanguages(): () => void {
  void useLanguages.getState().refresh();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void useLanguages.getState().refresh(), RECOUNT_DELAY_MS);
  };
  const unsubscribeTree = useTree.subscribe((state, previous) => {
    if (state.git !== previous.git) schedule();
  });
  const disconnectFiles = window.fidget.onFilesChanged(schedule);
  const disconnectAgent = window.fidget.onAgentEvent(({ event }) => {
    if (event.type === 'turn_finished') schedule();
  });
  return () => {
    clearTimeout(timer);
    unsubscribeTree();
    disconnectFiles();
    disconnectAgent();
  };
}
