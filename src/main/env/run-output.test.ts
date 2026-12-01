import { describe, expect, it } from 'vitest';
import { RunOutput, stripAnsi } from './run-output';

describe('RunOutput', () => {
  it('shows the last line without colors, as a progress bar redraws it', () => {
    const output = new RunOutput(false);
    output.push('\x1b[34m==>\x1b[0m Downloading\r\n');
    output.push('#####   20%\r##########   60%\r\n');
    expect(output.lastLine).toBe('##########   60%');
    expect(stripAnsi('\x1b]0;title\x07ok')).toBe('ok');
  });

  it('waits for a password at once, even before the output goes quiet', () => {
    const output = new RunOutput(false);
    output.push('==> Checking for `sudo` access (which may request your password)...\nPassword:');
    expect(output.wait(false)).toBe('password');
    output.push('\n==> Installing\n');
    expect(output.wait(true)).toBeNull();
  });

  it("reads gh's one-time code and its prompt to open the browser", () => {
    const output = new RunOutput(true);
    output.push('! First copy your one-time code: AB12-CD34\n');
    output.push('Press Enter to open https://github.com/login/device in your browser... ');
    expect(output.deviceCode).toBe('AB12-CD34');
    expect(output.wait(false)).toBe('deviceCode');
  });

  it('takes an unfinished question as waiting only once the output is quiet', () => {
    const output = new RunOutput(false);
    output.push('? Authenticate Git with your GitHub credentials? (Y/n) ');
    expect(output.wait(false)).toBeNull();
    expect(output.wait(true)).toBe('input');
    output.push('\nDownloading 45 MB');
    expect(output.wait(true)).toBeNull();
  });

  it('reads the page and the code prompt of `claude auth login` (2.1.332, 2026-12-01)', () => {
    // Recorded from the real CLI in a pty; the page's query is shortened.
    const output = new RunOutput(true);
    output.push(
      "Opening browser to sign in…\r\nIf the browser didn't open, visit:\r\n" +
        '\x1b]8;;https://claude.ai/oauth/authorize?code=true\x07\x1b[94m' +
        'https://claude.ai/oauth/authorize?code=true\x1b[39m\x1b]8;;\x07\r\n' +
        'Paste code here if prompted > ',
    );
    expect(output.url).toBe('https://claude.ai/oauth/authorize?code=true');
    expect(output.lastLine).toBe('Paste code here if prompted >');
    expect(output.wait(false)).toBe('browser');
    expect(output.wait(true)).toBe('browser');
  });

  it('keeps a sign-in page only for sign-ins', () => {
    const page = 'Opening https://claude.ai/oauth/authorize?code=true in your browser\n';
    const signIn = new RunOutput(true);
    signIn.push(page);
    expect(signIn.url).toBe('https://claude.ai/oauth/authorize?code=true');
    expect(signIn.wait(true)).toBe('browser');
    const install = new RunOutput(false);
    install.push(page);
    expect(install.url).toBeNull();
    expect(install.wait(true)).toBeNull();
  });
});
