import { app } from 'electron';
import { execa } from 'execa';
import type { InstallMethod, UpdateChannel } from '../../../shared/claude-update';

export interface InstallInfo {
  method: InstallMethod | null;
  channel: UpdateChannel | null;
}

const METHODS: Record<string, InstallMethod> = {
  homebrew: 'homebrew',
  winget: 'winget',
  npm: 'npm',
  'npm-global': 'npm',
  'npm-local': 'npm',
};

/**
 * Reads `Package manager:` and `Auto-update channel:` from `claude doctor`. The output is
 * text for people, so anything unexpected gives null and the caller falls back to the path.
 */
export function parseDoctor(output: string): InstallInfo {
  const field = (name: string) =>
    new RegExp(`^\\s*${name}:\\s*(.+?)\\s*$`, 'im').exec(output)?.[1]?.toLowerCase() ?? null;
  const manager = field('Package manager');
  const running = /^\s*Running:\s*([\w-]+)/im.exec(output)?.[1]?.toLowerCase() ?? null;
  const channel = field('Auto-update channel');
  const method = manager ? (METHODS[manager] ?? 'other') : running === 'native' ? 'native' : null;
  return {
    method,
    channel: channel === 'latest' || channel === 'stable' ? channel : null,
  };
}

/** What the path alone says, for when `claude doctor` gave nothing. */
export function installFromPath(executable: string): InstallInfo {
  const normal = executable.replace(/\\/g, '/');
  if (normal.includes('/Caskroom/claude-code@latest/'))
    return { method: 'homebrew', channel: 'latest' };
  if (normal.includes('/Caskroom/claude-code/')) return { method: 'homebrew', channel: 'stable' };
  if (normal.includes('/WinGet/')) return { method: 'winget', channel: null };
  if (normal.includes('/node_modules/')) return { method: 'npm', channel: null };
  if (normal.includes('/.local/share/claude/') || normal.endsWith('/.local/bin/claude')) {
    return { method: 'native', channel: null };
  }
  return { method: null, channel: null };
}

const DOCTOR_TIMEOUT_MS = 15_000;

export async function installInfo(executable: string): Promise<InstallInfo> {
  const fromPath = installFromPath(executable);
  try {
    const { stdout } = await execa(executable, ['doctor'], {
      timeout: DOCTOR_TIMEOUT_MS,
      stdin: 'ignore',
      reject: false,
    });
    const fromDoctor = parseDoctor(stdout);
    return {
      method: fromDoctor.method ?? fromPath.method,
      channel: fromDoctor.channel ?? fromPath.channel,
    };
  } catch {
    return fromPath;
  }
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const FETCH_TIMEOUT_MS = 5000;
/** Both answer without an account; neither is a documented API, so a failure means "unknown". */
const LATEST_SOURCES = [
  {
    url: 'https://downloads.claude.ai/claude-code-releases/latest',
    read: (text: string) => text.trim(),
  },
  {
    url: 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
    read: (text: string) => {
      const value: unknown = JSON.parse(text);
      return typeof value === 'object' && value !== null && 'version' in value
        ? String(value.version)
        : '';
    },
  },
];

/** Tests name the answer instead of going to the network. Ignored in packaged builds. */
function testLatest(): string | null | undefined {
  const value = process.env['FIDGET_CLAUDE_LATEST'];
  if (app.isPackaged || value === undefined) return undefined;
  return VERSION_PATTERN.test(value) ? value : null;
}

/** The newest version of the `latest` channel. Only the version is asked for (4.16). */
export async function fetchLatestVersion(): Promise<string | null> {
  const override = testLatest();
  if (override !== undefined) return override;
  for (const source of LATEST_SOURCES) {
    try {
      const response = await fetch(source.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) continue;
      const version = source.read(await response.text());
      if (VERSION_PATTERN.test(version)) return version;
    } catch {
      // Offline or the source changed: try the next one, then give up quietly.
    }
  }
  return null;
}

export interface UpdateProgram {
  /** Looked up on PATH. */
  name: string;
  args: string[];
}

/**
 * What updates an install made by a package manager. For Homebrew `claude update` only prints
 * the `brew upgrade` command (research, CLI 2.1.332), so Fidget IDE runs the package manager
 * itself. Null means `claude update`, which updates npm and other installs on its own.
 */
export function updateProgram(
  method: InstallMethod | null,
  channel: UpdateChannel | null,
): UpdateProgram | null {
  if (method === 'homebrew') {
    return {
      name: 'brew',
      args: ['upgrade', channel === 'stable' ? 'claude-code' : 'claude-code@latest'],
    };
  }
  if (method === 'winget') return { name: 'winget', args: ['upgrade', 'Anthropic.ClaudeCode'] };
  return null;
}
