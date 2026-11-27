/** Terminals in center tabs (0.3.1, D-126). */

export type TerminalEvent =
  | { type: 'data'; id: string; data: string }
  /** The program in the foreground changed, such as `zsh` to `npm`. */
  | { type: 'title'; id: string; title: string }
  | { type: 'exit'; id: string; code: number };

export interface TerminalSize {
  cols: number;
  rows: number;
}

/** Messages between a terminal tab and its frame, where xterm.js runs. */
export type TerminalRequest =
  | { type: 'data'; data: string }
  | { type: 'exit'; code: number }
  | { type: 'focus' }
  /** From the settings; open terminals follow at once. */
  | { type: 'font'; size: number };

export type TerminalReply =
  | ({ type: 'ready' } & TerminalSize)
  | ({ type: 'resize' } & TerminalSize)
  | { type: 'input'; data: string };
