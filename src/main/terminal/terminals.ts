import { app, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import * as pty from 'node-pty';
import treeKill from 'tree-kill';
import { IpcChannel } from '../../shared/ipc';
import type { TerminalEvent } from '../../shared/terminal';
import { settings } from '../settings';

/**
 * Terminals in center tabs (0.3.1, D-126): the user's shell in the project folder, one
 * node-pty process per tab. Output goes to the window that opened it; the processes end
 * with the tab or the window.
 */

/** Output arrives in many small pieces; one message per frame is plenty for xterm. */
const FLUSH_MS = 8;
const TITLE_POLL_MS = 1000;
/**
 * Markers of a Claude Code process that started Fidget, say `npm run dev` from one: a
 * `claude` in this terminal would take itself for that session's child and stop saving
 * its transcript. Settings such as `CLAUDE_CODE_USE_BEDROCK` stay.
 */
const INHERITED_MARKERS = new Set([
  'CLAUDECODE',
  'CLAUDE_PID',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ATTACH_CONSOLE',
  // Fidget's git reads skip optional locks (D-119); the user's own git should not.
  'GIT_OPTIONAL_LOCKS',
]);

interface Terminal {
  id: string;
  contents: WebContents;
  child: pty.IPty;
  shell: string;
  pending: string;
  flush?: ReturnType<typeof setTimeout>;
  titlePoll: ReturnType<typeof setInterval>;
  title: string;
}

const terminals = new Map<string, Terminal>();

/** The shell when the setting is empty. */
function defaultShell(): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] };
  // A login shell reads the same profile as the user's own terminal app.
  return { file: process.env['SHELL'] || '/bin/sh', args: ['-l'] };
}

export function defaultShellLabel(): string {
  const { file, args } = defaultShell();
  return [file, ...args].join(' ');
}

/**
 * The shell from the settings, or the user's own; tests may set theirs outside the packaged app.
 * A chosen program is one name or path, so paths with spaces work; Unix shells start as login
 * shells, as the default one does.
 */
function userShell(): { file: string; args: string[] } {
  const override = process.env['FIDGET_SHELL'];
  if (override && !app.isPackaged) return { file: override, args: [] };
  const chosen = settings.getAppSettings().terminalShell;
  if (!chosen) return defaultShell();
  return { file: chosen, args: process.platform === 'win32' ? [] : ['-l'] };
}

function send(contents: WebContents, event: TerminalEvent): void {
  if (!contents.isDestroyed()) contents.send(IpcChannel.TerminalEvent, event);
}

/** The program in the foreground, such as `zsh`, `npm` or `claude`. */
function titleOf(terminal: Terminal): string {
  try {
    return path.basename(terminal.child.process) || terminal.shell;
  } catch {
    return terminal.shell;
  }
}

/** Electron's switches, Fidget's own git setting and inherited session markers stay out. */
function environment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !INHERITED_MARKERS.has(key)) env[key] = value;
  }
  env['TERM'] = 'xterm-256color';
  env['COLORTERM'] = 'truecolor';
  env['TERM_PROGRAM'] = 'FidgetIDE';
  return env;
}

export interface OpenOptions {
  cwd: string;
  cols: number;
  rows: number;
  /** Typed into the shell once it starts, such as `claude --resume …`. */
  command?: string;
  /** Runs this program instead of a shell, such as `claude update`; the tab ends with it. */
  program?: { file: string; args: string[] };
  /** Each piece of output, as it arrives, before it is batched for the window. */
  onData?: (data: string) => void;
  /** Called when the program, or the shell, exits. */
  onExit?: (code: number) => void;
}

export function openTerminal(contents: WebContents, options: OpenOptions): string {
  const { file, args } = options.program ?? userShell();
  const child = pty.spawn(file, args, {
    name: 'xterm-256color',
    cwd: options.cwd,
    cols: Math.max(2, options.cols),
    rows: Math.max(1, options.rows),
    env: environment(),
  });
  const shell = path.basename(file).replace(/\.exe$/i, '');
  const id = randomUUID();
  const terminal: Terminal = {
    id,
    contents,
    child,
    shell,
    pending: '',
    // Empty, so the first poll always names the program, even when it is the shell itself.
    title: '',
    titlePoll: setInterval(() => {
      const title = titleOf(terminal);
      if (title === terminal.title) return;
      terminal.title = title;
      send(contents, { type: 'title', id, title });
    }, TITLE_POLL_MS),
  };
  terminals.set(id, terminal);

  child.onData((data) => {
    options.onData?.(data);
    terminal.pending += data;
    terminal.flush ??= setTimeout(() => {
      terminal.flush = undefined;
      const chunk = terminal.pending;
      terminal.pending = '';
      send(contents, { type: 'data', id, data: chunk });
    }, FLUSH_MS);
  });
  child.onExit(({ exitCode }) => {
    clearInterval(terminal.titlePoll);
    if (terminal.flush) {
      clearTimeout(terminal.flush);
      send(contents, { type: 'data', id, data: terminal.pending });
    }
    terminals.delete(id);
    send(contents, { type: 'exit', id, code: exitCode });
    options.onExit?.(exitCode);
  });
  // The tty keeps typed input until the shell reads it.
  if (options.command) child.write(`${options.command}\r`);
  return id;
}

function owned(contents: WebContents, id: string): Terminal | undefined {
  const terminal = terminals.get(id);
  return terminal?.contents === contents ? terminal : undefined;
}

export function writeTerminal(contents: WebContents, id: string, data: string): void {
  owned(contents, id)?.child.write(data);
}

export function resizeTerminal(contents: WebContents, id: string, cols: number, rows: number) {
  const terminal = owned(contents, id);
  if (!terminal || cols < 2 || rows < 1) return;
  try {
    terminal.child.resize(cols, rows);
  } catch {
    // The process ended a moment ago.
  }
}

/** True when something other than the shell itself runs: closing would stop it. */
export function terminalBusy(contents: WebContents, id: string): boolean {
  const terminal = owned(contents, id);
  if (!terminal) return false;
  return titleOf(terminal) !== terminal.shell;
}

function stop(terminal: Terminal): void {
  clearInterval(terminal.titlePoll);
  clearTimeout(terminal.flush);
  terminals.delete(terminal.id);
  // The shell and whatever it started, such as a dev server.
  treeKill(terminal.child.pid, 'SIGKILL', () => undefined);
}

export function closeTerminal(contents: WebContents, id: string): void {
  const terminal = owned(contents, id);
  if (terminal) stop(terminal);
}

export function closeTerminalsOf(contents: WebContents): void {
  for (const terminal of [...terminals.values()]) {
    if (terminal.contents === contents) stop(terminal);
  }
}

/** `claude --resume <id>` as the user's shell reads it, quoting the CLI's path. */
export function resumeCommand(claudePath: string, sessionId: string): string {
  if (process.platform === 'win32')
    return `& '${claudePath.replace(/'/g, "''")}' --resume ${sessionId}`;
  return `'${claudePath.replace(/'/g, `'\\''`)}' --resume ${sessionId}`;
}
