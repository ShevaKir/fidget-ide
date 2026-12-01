import { create } from 'zustand';
import { runKey, type ToolId, type ToolRun, type ToolRunKind } from '../../../shared/environment';
import { forgetTerminalOutput, subscribeTerminalEvents } from './terminals';

/** Until the details measure the terminal; it resizes right after. */
const FIRST_SIZE = { cols: 100, rows: 12 };

interface ToolRunsState {
  /** By `runKey`: one run per tool and kind, kept after it ends until dismissed. */
  runs: Record<string, ToolRun>;
  error: string | null;
  start(tool: ToolId, kind: ToolRunKind): Promise<void>;
  dismiss(key: string): void;
  clearError(): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

let connected = false;

function connect(): void {
  if (connected) return;
  connected = true;
  subscribeTerminalEvents();
  window.fidget.onToolRunChanged((run) => {
    useToolRuns.setState((state) => ({
      runs: { ...state.runs, [runKey(run.tool, run.kind)]: run },
    }));
  });
}

/**
 * Installs, sign-ins and Claude Code's update (D-149): a card shows how each goes, with the
 * terminal it runs in folded into its details.
 */
export const useToolRuns = create<ToolRunsState>((set, get) => ({
  runs: {},
  error: null,
  start: async (tool, kind) => {
    connect();
    const key = runKey(tool, kind);
    const previous = get().runs[key];
    if (previous) forgetTerminalOutput(previous.id);
    try {
      const run = await window.fidget.startToolRun(tool, kind, FIRST_SIZE);
      // An event may have come first with a newer state of the same run.
      set((state) => ({
        runs: { ...state.runs, [key]: state.runs[key]?.id === run.id ? state.runs[key] : run },
        error: null,
      }));
    } catch (error) {
      set({ error: messageOf(error) });
    }
  },
  dismiss: (key) => {
    const run = get().runs[key];
    if (!run) return;
    if (run.phase === 'running' || run.phase === 'waiting') window.fidget.stopToolRun(run.id);
    forgetTerminalOutput(run.id);
    set((state) => ({
      runs: Object.fromEntries(Object.entries(state.runs).filter(([other]) => other !== key)),
    }));
  },
  clearError: () => set({ error: null }),
}));

export const isActive = (run: ToolRun | undefined) =>
  run !== undefined && (run.phase === 'running' || run.phase === 'waiting');
