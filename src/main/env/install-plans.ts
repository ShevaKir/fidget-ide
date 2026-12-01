import type { ToolCommand, ToolId } from '../../shared/environment';

/**
 * What installs each tool, by platform and package manager (spec 4.23): only official sources,
 * the exact command shown before it runs. Commands are checked against the pages in
 * `installSource` on 2026-12-01 (docs/research/install-sources.md); check them again when a
 * tool changes how it ships.
 */

export type PackageManager = 'homebrew' | 'winget' | 'apt' | 'dnf' | 'pacman';

export const PACKAGE_MANAGER_LABELS: Record<PackageManager, string> = {
  homebrew: 'Homebrew',
  winget: 'winget',
  apt: 'apt',
  dnf: 'dnf',
  pacman: 'pacman',
};

const HOMEBREW_INSTALL =
  '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"';
const CLAUDE_NATIVE_INSTALL = 'curl -fsSL https://claude.ai/install.sh | bash';
const CLAUDE_NATIVE_INSTALL_WINDOWS = 'irm https://claude.ai/install.ps1 | iex';

/** The official page each command comes from; Launcher and the settings link to it (D-150). */
export function installSource(tool: ToolId, platform: NodeJS.Platform): string | null {
  const os = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux';
  switch (tool) {
    case 'claude':
      return 'https://code.claude.com/docs/en/setup';
    case 'git':
      return `https://git-scm.com/install/${os}`;
    case 'gh':
      if (platform === 'win32')
        return 'https://github.com/cli/cli/blob/trunk/docs/install_windows.md';
      if (platform === 'linux')
        return 'https://github.com/cli/cli/blob/trunk/docs/install_linux.md';
      return 'https://github.com/cli/cli#installation';
    case 'chrome':
      return 'https://www.google.com/chrome/';
    case 'packageManager':
      // A Linux distribution comes with its package manager.
      if (platform === 'win32')
        return 'https://learn.microsoft.com/windows/package-manager/winget/';
      return platform === 'darwin' ? 'https://brew.sh/' : null;
  }
}

const LINUX_INSTALL: Record<'apt' | 'dnf' | 'pacman', (name: string) => string> = {
  apt: (name) => `sudo apt install -y ${name}`,
  dnf: (name) => `sudo dnf install -y ${name}`,
  pacman: (name) => `sudo pacman -S --noconfirm ${name}`,
};

const plain = (command: string): ToolCommand => ({ command, admin: false });
const admin = (command: string): ToolCommand => ({ command, admin: true });

export type InstallPlan =
  | { kind: 'command'; command: ToolCommand }
  /** Installs through the package manager, which is not there yet. */
  | { kind: 'needsPackageManager' }
  /** No official command: the user installs it from the vendor's site. */
  | { kind: 'manual' };

/** The package manager this platform expects, for the "system" row when none is found. */
export function expectedPackageManager(platform: NodeJS.Platform): PackageManager | null {
  if (platform === 'darwin') return 'homebrew';
  if (platform === 'win32') return 'winget';
  return null;
}

export function installPlan(
  tool: ToolId,
  platform: NodeJS.Platform,
  manager: PackageManager | null,
): InstallPlan {
  const command = (value: ToolCommand): InstallPlan => ({ kind: 'command', command: value });
  if (tool === 'chrome') return { kind: 'manual' };

  if (tool === 'packageManager') {
    // Homebrew asks for the password itself; winget comes with Windows.
    return platform === 'darwin' ? command(admin(HOMEBREW_INSTALL)) : { kind: 'manual' };
  }

  if (platform === 'darwin') {
    if (manager === 'homebrew') {
      if (tool === 'git') return command(plain('brew install git'));
      if (tool === 'claude') return command(plain('brew install --cask claude-code@latest'));
      return command(plain('brew install gh'));
    }
    if (tool === 'git') return command(plain('xcode-select --install'));
    if (tool === 'claude') return command(plain(CLAUDE_NATIVE_INSTALL));
    return { kind: 'needsPackageManager' };
  }

  if (platform === 'win32') {
    if (manager !== 'winget') {
      return tool === 'claude'
        ? command(plain(CLAUDE_NATIVE_INSTALL_WINDOWS))
        : { kind: 'needsPackageManager' };
    }
    if (tool === 'git') return command(plain('winget install --id Git.Git -e --source winget'));
    if (tool === 'claude') return command(plain('winget install Anthropic.ClaudeCode'));
    return command(plain('winget install --id GitHub.cli --source winget'));
  }

  // Linux: Claude Code from its own installer, the rest from the distribution.
  if (tool === 'claude') return command(plain(CLAUDE_NATIVE_INSTALL));
  // gh's own apt repository needs several steps, and Debian's package is broken: by hand.
  if (tool === 'gh' && manager === 'apt') return { kind: 'manual' };
  if (manager === 'apt' || manager === 'dnf' || manager === 'pacman') {
    const name = tool === 'gh' && manager === 'pacman' ? 'github-cli' : tool;
    return command(admin(LINUX_INSTALL[manager](name)));
  }
  return { kind: 'needsPackageManager' };
}

/**
 * The sign-in of a tool (spec 4.23, "Вход в сервисы"). `gh` goes straight to the browser with
 * HTTPS for git, so the card shows its one-time code instead of a menu of questions (D-149).
 * Arguments are split on spaces: keep them free of quoting.
 */
export function signInCommand(tool: ToolId): ToolCommand | null {
  if (tool === 'claude') return plain('claude auth login');
  if (tool === 'gh') return plain('gh auth login --web --git-protocol https --hostname github.com');
  return null;
}

/** A password in a proxy URL stays out of the window. */
export function maskProxy(value: string): string {
  return value.replace(/(\/\/[^:/@\s]+:)[^@/\s]+@/, '$1***@');
}
