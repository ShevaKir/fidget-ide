import { BrowserWindow } from 'electron';
import {
  compareVersions,
  TESTED_CLAUDE_VERSION,
  type ClaudeUpdate,
} from '../../shared/claude-update';
import { IpcChannel, type ClaudeInstall } from '../../shared/ipc';
import { detectClaude } from './claude-detect';
import { fetchLatestVersion, installInfo, type InstallInfo } from './claude/updates';
import { runningSessionCount } from './sessions';

/** Several project windows opening one after another ask the network once (D-138). */
const LATEST_TTL_MS = 10 * 60_000;
const SWITCH_TO_LATEST =
  'brew uninstall --cask claude-code && brew install --cask claude-code@latest';

let install: Promise<ClaudeInstall | null> | null = null;
let latest: { value: string | null; at: number } | null = null;
/** `claude doctor` takes about a second; the method changes only with a reinstall. */
const methods = new Map<string, Promise<InstallInfo>>();

export function currentInstall(): Promise<ClaudeInstall | null> {
  install ??= detectClaude();
  return install;
}

async function latestVersion(force: boolean): Promise<string | null> {
  if (!force && latest && Date.now() - latest.at < LATEST_TTL_MS) return latest.value;
  const value = await fetchLatestVersion();
  latest = { value, at: Date.now() };
  return value;
}

function methodOf(path: string): Promise<InstallInfo> {
  let info = methods.get(path);
  if (!info) {
    info = installInfo(path);
    methods.set(path, info);
  }
  return info;
}

/**
 * The installed version against the `latest` channel. Asked when a project window opens;
 * `force` reads the CLI and the network again, as after an update.
 */
export async function claudeUpdate(force = false): Promise<ClaudeUpdate | null> {
  if (force) install = null;
  const found = await currentInstall();
  if (!found) return null;
  const [newest, { method, channel }] = await Promise.all([
    latestVersion(force),
    methodOf(found.path),
  ]);
  const { version } = found;
  const newer = version !== null && newest !== null && compareVersions(newest, version) > 0;
  return {
    version,
    latest: newest,
    method,
    channel,
    available: newer && method !== 'native',
    command: 'claude update',
    switchCommand: method === 'homebrew' && channel === 'stable' ? SWITCH_TO_LATEST : null,
    newerThanTested: version !== null && compareVersions(version, TESTED_CLAUDE_VERSION) > 0,
    runningSessions: runningSessionCount(),
  };
}

/** After an update every window sees the new version without a restart. */
export async function refreshClaudeEverywhere(): Promise<void> {
  const update = await claudeUpdate(true);
  const found = await currentInstall();
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IpcChannel.ClaudeChanged, { install: found, update });
  }
}
