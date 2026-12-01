import type { ToolRunWait } from '../../shared/environment';

/**
 * Reads the output of an install, a sign-in or an update (D-149): its last line for the card,
 * and what it waits for, so the card can answer with a button or open the details.
 */

const ANSI =
  // eslint-disable-next-line no-control-regex
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[=>78]/g;
const TAIL = 8192;
const MAX_LINE = 240;

const PASSWORD = /(password|passphrase|пароль)[^\n]*:\s*$/i;
/** `gh auth login --web`: "! First copy your one-time code: ABCD-1234". */
const DEVICE_CODE = /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/;
const PRESS_ENTER = /press enter/i;
const URL = /https:\/\/[^\s"'<>]+/;
/** `claude auth login` after printing its page: "Paste code here if prompted > ". */
const PASTE_CODE = /paste code/i;
/** An unfinished line that reads as a question: "(Y/n)", "[y/N]". */
const QUESTION = /[:?>\])]\s*$/;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

/** What the line shows once `\r` redraws it, as a progress bar does. */
function shown(line: string): string {
  const parts = line.split('\r').filter((part) => part.trim() !== '');
  return (parts.at(-1) ?? '').trim();
}

export class RunOutput {
  private text = '';
  deviceCode: string | null = null;
  url: string | null = null;

  /** Only a sign-in prints a page to open; install output links to release notes. */
  constructor(private readonly signIn: boolean) {}

  push(chunk: string): void {
    this.text = (this.text + stripAnsi(chunk).replace(/\r\n/g, '\n')).slice(-TAIL);
    this.deviceCode ??= DEVICE_CODE.exec(this.text)?.[1] ?? null;
    if (this.signIn) this.url ??= URL.exec(this.text)?.[0] ?? null;
  }

  /** The line the program is writing now, before its newline: where prompts wait. */
  get partial(): string {
    return shown(this.text.slice(this.text.lastIndexOf('\n') + 1));
  }

  get lastLine(): string {
    const lines = this.text.split('\n');
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = shown(lines[index] ?? '');
      if (line) return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
    }
    return '';
  }

  /** `idle`: no output for a while, so an unfinished line is a question, not progress. */
  wait(idle: boolean): ToolRunWait | null {
    const partial = this.partial;
    if (PASSWORD.test(partial)) return 'password';
    if (this.deviceCode && PRESS_ENTER.test(partial)) return 'deviceCode';
    // The page is the answer; a code from it goes in the card's field, not the terminal.
    if (this.url && PASTE_CODE.test(partial)) return 'browser';
    if (!idle) return null;
    if (partial && QUESTION.test(partial)) return 'input';
    if (this.url) return 'browser';
    return null;
  }
}
