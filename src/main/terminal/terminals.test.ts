import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: false } }));
vi.mock('node-pty', () => ({ spawn: vi.fn() }));
// The shell setting lives in electron-store, which needs a real Electron process.
vi.mock('../settings', () => ({ settings: {} }));

const { resumeCommand } = await import('./terminals');

describe('resumeCommand', () => {
  it('quotes the CLI path for the shell', () => {
    if (process.platform === 'win32') return;
    expect(resumeCommand('/opt/my tools/claude', 'abc')).toBe(
      "'/opt/my tools/claude' --resume abc",
    );
    expect(resumeCommand("/x/it's/claude", 'abc')).toBe("'/x/it'\\''s/claude' --resume abc");
  });
});
