import { describe, expect, it } from 'vitest';
import { installPlan, maskProxy, signInCommand } from './install-plans';

const command = (plan: ReturnType<typeof installPlan>) =>
  plan.kind === 'command' ? plan.command : plan.kind;

describe('installPlan', () => {
  it('uses Homebrew on macOS, with the latest channel of Claude Code (D-138)', () => {
    expect(command(installPlan('gh', 'darwin', 'homebrew'))).toEqual({
      command: 'brew install gh',
      admin: false,
    });
    expect(command(installPlan('claude', 'darwin', 'homebrew'))).toMatchObject({
      command: 'brew install --cask claude-code@latest',
    });
  });

  it('falls back to official installers on macOS without Homebrew', () => {
    expect(command(installPlan('git', 'darwin', null))).toMatchObject({
      command: 'xcode-select --install',
    });
    expect(command(installPlan('claude', 'darwin', null))).toMatchObject({
      command: 'curl -fsSL https://claude.ai/install.sh | bash',
    });
    expect(command(installPlan('gh', 'darwin', null))).toBe('needsPackageManager');
    expect(command(installPlan('packageManager', 'darwin', null))).toMatchObject({ admin: true });
  });

  it('uses winget on Windows and the distribution on Linux', () => {
    expect(command(installPlan('gh', 'win32', 'winget'))).toMatchObject({
      command: 'winget install --id GitHub.cli -e',
    });
    expect(command(installPlan('git', 'linux', 'apt'))).toEqual({
      command: 'sudo apt install -y git',
      admin: true,
    });
    expect(command(installPlan('gh', 'linux', 'pacman'))).toMatchObject({
      command: 'sudo pacman -S --noconfirm github-cli',
    });
    expect(command(installPlan('claude', 'linux', 'dnf'))).toMatchObject({
      command: 'curl -fsSL https://claude.ai/install.sh | bash',
    });
  });

  it('never installs Chrome from here', () => {
    expect(command(installPlan('chrome', 'darwin', 'homebrew'))).toBe('manual');
  });
});

describe('signInCommand', () => {
  it('signs in only where a tool has its own login', () => {
    expect(signInCommand('claude')?.command).toBe('claude auth login');
    expect(signInCommand('gh')?.command).toBe(
      'gh auth login --web --git-protocol https --hostname github.com',
    );
    expect(signInCommand('git')).toBeNull();
  });
});

describe('maskProxy', () => {
  it('hides the password of a proxy URL', () => {
    expect(maskProxy('http://user:secret@proxy.local:8080')).toBe(
      'http://user:***@proxy.local:8080',
    );
    expect(maskProxy('http://proxy.local:8080')).toBe('http://proxy.local:8080');
  });
});
