import { create } from 'zustand';
import type { TerminalEvent } from '../../../shared/terminal';
import { useLayout } from './layout';

/** Terminal tabs carry the id of their process in main (0.3.1, D-126). */
export const TERMINAL_TAB_PREFIX = 'terminal:';

/** Until the frame measures itself; it resizes the shell right after. */
const FIRST_SIZE = { cols: 100, rows: 30 };

export interface TerminalInfo {
  /** The program in the foreground, such as `zsh` or `claude`. */
  title: string;
  /** Exit code once the shell ended; the tab stays to show its last output. */
  exitCode: number | null;
}

interface TerminalsState {
  terminals: Record<string, TerminalInfo>;
  /** A busy terminal whose tab is about to close: the dialog asks first. */
  pendingClose: string | null;
  error: string | null;
  /** Opens a shell in a new tab; with a session id it runs `claude --resume` there. */
  open(resumeSessionId?: string): Promise<void>;
  askClose(tabId: string): Promise<void>;
  confirmClose(): void;
  cancelClose(): void;
  clearError(): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error);
}

const idOf = (tabId: string) => tabId.slice(TERMINAL_TAB_PREFIX.length);

/** Output for each terminal: a view takes it as it comes, the rest waits for the view. */
const listeners = new Map<string, (data: string) => void>();
const backlog = new Map<string, string[]>();
const exits = new Map<string, number>();
const exitListeners = new Map<string, (code: number) => void>();

/** The view of a terminal starts receiving its output, with what came before it. */
export function attachTerminal(
  id: string,
  onData: (data: string) => void,
  onExit: (code: number) => void,
): () => void {
  for (const data of backlog.get(id) ?? []) onData(data);
  backlog.delete(id);
  const exit = exits.get(id);
  if (exit !== undefined) onExit(exit);
  listeners.set(id, onData);
  exitListeners.set(id, onExit);
  return () => {
    listeners.delete(id);
    exitListeners.delete(id);
  };
}

function forget(id: string): void {
  backlog.delete(id);
  exits.delete(id);
  useTerminals.setState((state) => ({
    terminals: Object.fromEntries(Object.entries(state.terminals).filter(([key]) => key !== id)),
  }));
}

function closeTab(tabId: string): void {
  const id = idOf(tabId);
  window.fidget.closeTerminal(id);
  useLayout.getState().closeTab(tabId);
  forget(id);
}

async function showTerminal(opening: Promise<string>): Promise<void> {
  try {
    const id = await opening;
    useTerminals.setState((state) => ({
      terminals: { ...state.terminals, [id]: { title: '', exitCode: null } },
    }));
    useLayout.getState().openTab({ id: `${TERMINAL_TAB_PREFIX}${id}`, kind: 'terminal' });
  } catch (error) {
    useTerminals.setState({ error: messageOf(error) });
  }
}

export const useTerminals = create<TerminalsState>((set, get) => ({
  terminals: {},
  pendingClose: null,
  error: null,

  open: (resumeSessionId) => showTerminal(window.fidget.openTerminal(FIRST_SIZE, resumeSessionId)),

  askClose: async (tabId) => {
    const info = get().terminals[idOf(tabId)];
    const busy =
      info && info.exitCode === null
        ? await window.fidget.isTerminalBusy(idOf(tabId)).catch(() => false)
        : false;
    if (busy) set({ pendingClose: tabId });
    else closeTab(tabId);
  },

  confirmClose: () => {
    const tabId = get().pendingClose;
    set({ pendingClose: null });
    if (tabId) closeTab(tabId);
  },

  cancelClose: () => set({ pendingClose: null }),
  clearError: () => set({ error: null }),
}));

function receive(event: TerminalEvent): void {
  if (event.type === 'data') {
    const listener = listeners.get(event.id);
    if (listener) listener(event.data);
    else backlog.set(event.id, [...(backlog.get(event.id) ?? []), event.data]);
  } else if (event.type === 'title') {
    useTerminals.setState((state) => {
      const info = state.terminals[event.id];
      return info
        ? { terminals: { ...state.terminals, [event.id]: { ...info, title: event.title } } }
        : {};
    });
  } else {
    exits.set(event.id, event.code);
    exitListeners.get(event.id)?.(event.code);
    useTerminals.setState((state) => {
      const info = state.terminals[event.id];
      return info
        ? { terminals: { ...state.terminals, [event.id]: { ...info, exitCode: event.code } } }
        : {};
    });
  }
}

let subscribers = 0;
let unsubscribe: (() => void) | null = null;

/**
 * Output from main, once per window however many parts need it: terminal tabs, and the runs
 * of the environment section, which also work in Launcher (D-149).
 */
export function subscribeTerminalEvents(): () => void {
  subscribers += 1;
  unsubscribe ??= window.fidget.onTerminalEvent(receive);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    subscribers -= 1;
    if (subscribers === 0) {
      unsubscribe?.();
      unsubscribe = null;
    }
  };
}

/** Drops what a terminal printed once nothing will show it again, as a dismissed run. */
export function forgetTerminalOutput(id: string): void {
  backlog.delete(id);
  exits.delete(id);
}

/** Output and titles from main, and "New terminal" from the menu. */
export function connectTerminals(): () => void {
  const disconnectEvents = subscribeTerminalEvents();
  const disconnectMenu = window.fidget.onMenuCommand((command) => {
    if (command === 'terminal.new') void useTerminals.getState().open();
  });
  return () => {
    disconnectEvents();
    disconnectMenu();
  };
}
