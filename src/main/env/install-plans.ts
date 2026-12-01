import type { ToolCommand, ToolId } from '../../shared/environment';

/**
 * What installs each tool, by platform and package manager (spec 4.23): only official sources,
 * the exact command shown before it runs. Commands follow the tools' own install pages as of
 * 2026-11; check them again when a tool changes how it ships.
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
    if (manager !== 'winget') return { kind: 'needsPackageManager' };
    if (tool === 'git') return command(plain('winget install --id Git.Git -e'));
    if (tool === 'claude') return command(plain('winget install Anthropic.ClaudeCode'));
    return command(plain('winget install --id GitHub.cli -e'));
  }

  // Linux: Claude Code from its own installer, the rest from the distribution.
  if (tool === 'claude') return command(plain(CLAUDE_NATIVE_INSTALL));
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
