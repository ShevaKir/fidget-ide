import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '../styles/tokens.css';
import './frame.css';
import type { TerminalReply, TerminalRequest } from '../../../shared/terminal';

/**
 * One terminal tab (0.3.1, D-126). xterm.js adds `<style>` elements, which the app
 * window's CSP blocks, so it runs in this frame; the tab passes data to and from main.
 */

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const terminal = new Terminal({
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 13,
  lineHeight: 1.2,
  cursorBlink: true,
  scrollback: 10_000,
  allowProposedApi: false,
  // Option+key types the characters macOS keyboards put there, as Terminal.app does.
  macOptionIsMeta: false,
  theme: {
    background: token('--bg-app'),
    foreground: token('--text-primary'),
    cursor: token('--text-primary'),
    selectionBackground: `${token('--accent')}55`,
    // The same quiet slider as the diff view.
    scrollbarSliderBackground: `${token('--text-faint')}33`,
    scrollbarSliderHoverBackground: `${token('--text-faint')}55`,
    scrollbarSliderActiveBackground: `${token('--text-faint')}77`,
  },
});
const fit = new FitAddon();
terminal.loadAddon(fit);

function reply(message: TerminalReply) {
  window.parent.postMessage(message, '*');
}

const element = document.getElementById('terminal');
if (!element) throw new Error('No terminal element');
const host: HTMLElement = element;
terminal.open(host);

let last = { cols: 0, rows: 0 };
/** A hidden tab has no size; it keeps the last one until it shows again. */
function refit(): void {
  if (host.clientWidth === 0 || host.clientHeight === 0) return;
  fit.fit();
  if (terminal.cols === last.cols && terminal.rows === last.rows) return;
  last = { cols: terminal.cols, rows: terminal.rows };
  reply({ type: 'resize', ...last });
}

new ResizeObserver(refit).observe(host);
terminal.onData((data) => reply({ type: 'input', data }));

window.addEventListener('message', (event: MessageEvent<TerminalRequest>) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (message?.type === 'data') terminal.write(message.data);
  else if (message?.type === 'focus') terminal.focus();
  else if (message?.type === 'font' && message.size !== terminal.options.fontSize) {
    terminal.options.fontSize = message.size;
    refit();
  } else if (message?.type === 'exit') {
    terminal.write(`\r\n\x1b[2m[${message.code}]\x1b[0m\r\n`);
  }
});

void document.fonts.ready.then(() => {
  if (host.clientWidth > 0) fit.fit();
  last = { cols: terminal.cols, rows: terminal.rows };
  reply({ type: 'ready', ...last });
});
