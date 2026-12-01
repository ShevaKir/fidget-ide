import { app } from 'electron';
import { execa } from 'execa';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type {
  EnvironmentState,
  GitIdentity,
  ProxyVariable,
  ToolActionKind,
  ToolId,
  ToolStatus,
} from '../../shared/environment';
import { groupOf } from '../../shared/environment';
import { currentInstall } from '../agent/claude-update';
import { findAllExecutables } from './find-executable';
import {
  expectedPackageManager,
  installPlan,
  maskProxy,
  PACKAGE_MANAGER_LABELS,
  signInCommand,
  type PackageManager,
} from './install-plans';

/**
 * The environment section (0.4.1, D-147): which tools are there, their versions and sign-ins,
 * and the programs that install them or sign in, run in a terminal tab (spec 4.23).
 */

const PROBE_TIMEOUT_MS = 5000;
const PROXY_VARIABLES = ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY'];

/** End-to-end tests point the lookup at a folder of fake tools. Ignored in packaged builds. */
function lookupPath(): string | undefined {
  const override = process.env['FIDGET_ENV_PATH'];
  return !app.isPackaged && override !== undefined ? override : process.env['PATH'];
}

function findAll(name: string): string[] {
  return findAllExecutables(name, {
    pathValue: lookupPath(),
    platform: process.platform,
    pathExt: process.env['PATHEXT'],
  });
}

async function output(file: string, args: string[]): Promise<{ ok: boolean; text: string }> {
  const result = await execa(file, args, { timeout: PROBE_TIMEOUT_MS, reject: false });
  return { ok: result.exitCode === 0, text: `${result.stdout}\n${result.stderr}` };
}

export function parseVersion(text: string): string | null {
  return /\d+\.\d+(?:\.\d+)?/.exec(text)?.[0] ?? null;
}

function packageManager(): { manager: PackageManager; path: string } | null {
  const order: PackageManager[] =
    process.platform === 'darwin'
      ? ['homebrew']
      : process.platform === 'win32'
        ? ['winget']
        : ['apt', 'dnf', 'pacman'];
  for (const manager of order) {
    const found = findAll(manager === 'homebrew' ? 'brew' : manager)[0];
    if (found) return { manager, path: found };
  }
  return null;
}

function chromePath(): string | null {
  const override = process.env['FIDGET_CHROME_PATH'];
  if (!app.isPackaged && override !== undefined)
    return override && existsSync(override) ? override : null;
  if (process.platform === 'darwin') {
    const candidates = [
      '/Applications/Google Chrome.app',
      path.join(homedir(), 'Applications', 'Google Chrome.app'),
    ];
    return candidates.find((candidate) => existsSync(candidate)) ?? null;
  }
  if (process.platform === 'win32') {
    const roots = [
      process.env['PROGRAMFILES'],
      process.env['PROGRAMFILES(X86)'],
      process.env['LOCALAPPDATA'],
    ];
    for (const root of roots) {
      if (!root) continue;
      const candidate = path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe');
      if (existsSync(candidate)) return candidate;
    }
    return null;
  }
  return findAll('google-chrome')[0] ?? findAll('google-chrome-stable')[0] ?? null;
}

async function chromeVersion(found: string): Promise<string | null> {
  if (process.platform !== 'darwin' || !found.endsWith('.app')) return null;
  const plist = path.join(found, 'Contents', 'Info.plist');
  const { ok, text } = await output('plutil', [
    '-extract',
    'CFBundleShortVersionString',
    'raw',
    plist,
  ]);
  return ok ? parseVersion(text) : null;
}

function realpath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

function base(id: ToolId, manager: PackageManager | null): ToolStatus {
  const plan = installPlan(id, process.platform, manager);
  return {
    id,
    group: groupOf[id],
    label: null,
    found: false,
    path: null,
    version: null,
    signedIn: null,
    account: null,
    others: [],
    install: plan.kind === 'command' ? plan.command : null,
    installHint: plan.kind === 'command' ? null : plan.kind,
    signIn: null,
  };
}

async function gitStatus(manager: PackageManager | null): Promise<ToolStatus> {
  const status = base('git', manager);
  const found = findAll('git')[0];
  if (!found) return status;
  const { text } = await output(found, ['--version']);
  return { ...status, found: true, path: found, version: parseVersion(text) };
}

const claudeAuth = (text: string) => {
  try {
    const parsed = JSON.parse(text.trim()) as { loggedIn?: unknown; email?: unknown };
    return {
      signedIn: parsed.loggedIn === true,
      account: typeof parsed.email === 'string' ? parsed.email : null,
    };
  } catch {
    return { signedIn: null, account: null };
  }
};

async function claudeStatus(manager: PackageManager | null): Promise<ToolStatus> {
  const status = base('claude', manager);
  const found = await currentInstall();
  if (!found) return status;
  const { text } = await output(found.path, ['auth', 'status', '--json']);
  const used = realpath(found.path);
  const others = findAll('claude').filter((file) => realpath(file) !== used);
  return {
    ...status,
    found: true,
    path: found.path,
    version: found.version,
    ...claudeAuth(text),
    others,
    signIn: signInCommand('claude'),
  };
}

async function ghStatus(manager: PackageManager | null): Promise<ToolStatus> {
  const status = base('gh', manager);
  const found = findAll('gh')[0];
  if (!found) return status;
  const [version, auth] = await Promise.all([
    output(found, ['--version']),
    output(found, ['auth', 'status']),
  ]);
  return {
    ...status,
    found: true,
    path: found,
    version: parseVersion(version.text),
    signedIn: auth.ok,
    account: auth.ok ? (/account (\S+)/.exec(auth.text)?.[1] ?? null) : null,
    signIn: signInCommand('gh'),
  };
}

async function chromeStatus(): Promise<ToolStatus> {
  const status = base('chrome', null);
  const found = chromePath();
  if (!found) return status;
  return { ...status, found: true, path: found, version: await chromeVersion(found) };
}

async function managerStatus(
  found: { manager: PackageManager; path: string } | null,
): Promise<ToolStatus> {
  const status = base('packageManager', found?.manager ?? null);
  const expected = found?.manager ?? expectedPackageManager(process.platform);
  const label = expected ? PACKAGE_MANAGER_LABELS[expected] : null;
  if (!found) return { ...status, label };
  const { text } = await output(found.path, ['--version']);
  return {
    ...status,
    label,
    found: true,
    path: found.path,
    version: parseVersion(text),
    install: null,
  };
}

async function gitIdentity(git: ToolStatus): Promise<GitIdentity | null> {
  if (!git.path) return null;
  const read = async (key: string) =>
    (await output(git.path as string, ['config', '--global', '--get', key])).text.trim();
  const [name, email] = await Promise.all([read('user.name'), read('user.email')]);
  return { name, email };
}

function proxyVariables(): ProxyVariable[] {
  const found: ProxyVariable[] = [];
  for (const name of PROXY_VARIABLES) {
    const value = process.env[name] ?? process.env[name.toLowerCase()];
    if (value) found.push({ name, value: maskProxy(value) });
  }
  return found;
}

export async function environmentState(): Promise<EnvironmentState> {
  const manager = packageManager();
  const kind = manager?.manager ?? null;
  const tools = await Promise.all([
    gitStatus(kind),
    claudeStatus(kind),
    ghStatus(kind),
    chromeStatus(),
    managerStatus(manager),
  ]);
  const git = tools[0];
  return {
    platform: process.platform,
    tools,
    gitIdentity: await gitIdentity(git),
    proxy: proxyVariables(),
  };
}

/** `git config --global` at the user's request from the form (spec 4.23). */
export async function setGitIdentity(identity: GitIdentity): Promise<void> {
  const git = findAll('git')[0];
  if (!git) throw new Error('Git is not installed');
  for (const [key, value] of [
    ['user.name', identity.name],
    ['user.email', identity.email],
  ] as const) {
    const result = await execa(git, ['config', '--global', key, value], {
      timeout: PROBE_TIMEOUT_MS,
      reject: false,
    });
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `git config ${key} failed`);
  }
}

/**
 * The program a terminal tab runs for an install or a sign-in. Main picks it from the tool and
 * the kind, never from text the window sends, and the window has shown the same command.
 */
export async function toolProgram(
  tool: ToolId,
  kind: ToolActionKind,
): Promise<{ file: string; args: string[] }> {
  if (kind === 'signIn') {
    if (tool === 'claude') {
      const found = await currentInstall();
      if (!found) throw new Error('Claude Code is not installed');
      return { file: found.path, args: ['auth', 'login'] };
    }
    const gh = tool === 'gh' ? findAll('gh')[0] : undefined;
    if (!gh) throw new Error('Nothing to sign in to');
    return { file: gh, args: ['auth', 'login'] };
  }
  const plan = installPlan(tool, process.platform, packageManager()?.manager ?? null);
  if (plan.kind !== 'command') throw new Error('This tool is installed by hand');
  if (process.platform === 'win32') {
    return { file: 'powershell.exe', args: ['-NoProfile', '-Command', plan.command.command] };
  }
  return { file: '/bin/sh', args: ['-c', plan.command.command] };
}
