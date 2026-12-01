import { BrowserWindow } from 'electron';
import { realpathSync } from 'node:fs';
import {
  compareVersions,
  TESTED_CLAUDE_VERSION,
  type ClaudeUpdate,
} from '../../shared/claude-update';
import { IpcChannel, type ClaudeInstall } from '../../shared/ipc';
import { detectClaude } from './claude-detect';
import { findAll } from '../env/lookup';
import {
  fetchLatestVersion,
  installFromPath,
  installInfo,
  updateProgram,
  type InstallInfo,
} from './claude/updates';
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

function realpath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/** The program that updates this install, with its full path, or null for `claude update`. */
export async function updateLaunch(): Promise<{
  name: string;
  file: string;
  args: string[];
} | null> {
  const found = await currentInstall();
  if (!found) return null;
  const { method, channel } = await methodOf(found.path);
  // The cask is in the path; the doctor's channel is a setting that may differ from it.
  const cask = installFromPath(realpath(found.path)).channel ?? channel;
  const program = updateProgram(method, cask);
  const file = program ? findAll(program.name)[0] : undefined;
  return program && file ? { ...program, file } : null;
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
  const launch = await updateLaunch();
  const newer = version !== null && newest !== null && compareVersions(newest, version) > 0;
  return {
    version,
    latest: newest,
    method,
    channel,
    available: newer && method !== 'native',
    command: launch ? [launch.name, ...launch.args].join(' ') : 'claude update',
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
