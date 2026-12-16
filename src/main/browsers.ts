import { execFile, spawn } from 'node:child_process';
import { app } from 'electron';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Browser } from '../shared/ipc';

/** How to start one browser with a link: a program and its arguments. */
interface Launch {
  command: string;
  args(url: string): string[];
}

interface Found extends Browser {
  launch: Launch;
}

/** Browsers change rarely; the list is read again after this long. */
const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; list: Promise<Found[]> } | null = null;

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { encoding: 'utf8', timeout: 10_000 }, (error, stdout) =>
      resolve(error ? '' : stdout),
    );
  });
}

/** Drops copies of one browser found twice, such as under two registry keys. */
function unique(list: Found[]): Found[] {
  const seen = new Set<string>();
  return list
    .filter((browser) => {
      const key = browser.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// macOS: Launch Services knows every app that opens https links.
const MAC_SCRIPT = `
ObjC.import('AppKit');
const link = $.NSURL.URLWithString('https://example.com');
const apps = $.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL(link);
const list = [];
for (let i = 0; i < apps.count; i++) {
  const app = apps.objectAtIndex(i).path.js;
  list.push({ path: app, name: $.NSFileManager.defaultManager.displayNameAtPath(app).js });
}
JSON.stringify(list);
`;

async function macBrowsers(): Promise<Found[]> {
  const output = await run('osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT]);
  let apps: { path: string; name: string }[] = [];
  try {
    apps = JSON.parse(output) as typeof apps;
  } catch {
    return [];
  }
  return apps.map((app) => ({
    id: app.path,
    name: app.name.replace(/\.app$/, ''),
    launch: { command: 'open', args: (url) => ['-a', app.path, url] },
  }));
}

/**
 * Windows lists browsers under `Clients\StartMenuInternet`: the key's default value is
 * the name, `shell\open\command` starts it. Reads the output of `reg query /s`.
 */
export function parseWindowsRegistry(output: string): { name: string; program: string }[] {
  const names = new Map<string, string>();
  const commands = new Map<string, string>();
  let key = '';
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) {
      key = line.trim();
      continue;
    }
    const value = /^\s+\(Default\)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/.exec(line)?.[1]?.trim();
    if (!value) continue;
    const browser = /\\StartMenuInternet\\([^\\]+)$/i.exec(key)?.[1];
    if (browser) names.set(browser, value);
    const opened = /\\StartMenuInternet\\([^\\]+)\\shell\\open\\command$/i.exec(key)?.[1];
    if (opened) commands.set(opened, value);
  }
  const list: { name: string; program: string }[] = [];
  for (const [browser, command] of commands) {
    const program = /^"([^"]+)"/.exec(command)?.[1] ?? command.split(' ')[0];
    if (program) list.push({ name: names.get(browser) ?? browser, program });
  }
  return list;
}

async function windowsBrowsers(): Promise<Found[]> {
  const keys = [
    'HKCU\\SOFTWARE\\Clients\\StartMenuInternet',
    'HKLM\\SOFTWARE\\Clients\\StartMenuInternet',
    'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet',
  ];
  const outputs = await Promise.all(keys.map((key) => run('reg', ['query', key, '/s'])));
  return outputs
    .flatMap(parseWindowsRegistry)
    .filter((browser) => existsSync(browser.program))
    .map((browser) => ({
      id: browser.program,
      name: browser.name,
      launch: { command: browser.program, args: (url) => [url] },
    }));
}

/** Splits an `Exec` line of a `.desktop` file into words, as the spec quotes them. */
export function splitExec(line: string): string[] {
  const words: string[] = [];
  let word = '';
  let quoted = false;
  let started = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index] as string;
    if (quoted && char === '\\' && index + 1 < line.length) {
      word += line[++index];
    } else if (char === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(char)) {
      if (started) words.push(word);
      word = '';
      started = false;
    } else {
      word += char;
      started = true;
    }
  }
  if (started) words.push(word);
  return words;
}

/**
 * A browser from a `.desktop` file: its name and the command with the link in place of
 * `%u`. Other field codes and Flatpak's `@@` markers are dropped. Null if it is no browser.
 */
export function parseDesktopEntry(
  text: string,
): { name: string; command: string; args: string[] } | null {
  const section = /^\[Desktop Entry\]$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const field = (name: string) =>
    new RegExp(`^${name}=(.*)$`, 'm').exec(section)?.[1]?.trim() ?? '';
  if (!/x-scheme-handler\/https?(;|$)/.test(field('MimeType'))) return null;
  if (field('Hidden') === 'true' || field('Type') !== 'Application') return null;
  const words = splitExec(field('Exec')).filter((word) => !/^@@[a-z]?$/.test(word));
  const [command, ...rest] = words;
  if (!command || !field('Name')) return null;
  return {
    name: field('Name'),
    command,
    args: rest.filter((word) => !/^%[a-zA-Z]$/.test(word) || /^%[uUfF]$/.test(word)),
  };
}

function linuxBrowsers(): Found[] {
  const home = homedir();
  const dataDirs = (process.env['XDG_DATA_DIRS'] || '/usr/local/share:/usr/share').split(':');
  const folders = [
    path.join(process.env['XDG_DATA_HOME'] || path.join(home, '.local', 'share'), 'applications'),
    ...dataDirs.map((folder) => path.join(folder, 'applications')),
    path.join(home, '.local', 'share', 'flatpak', 'exports', 'share', 'applications'),
    '/var/lib/flatpak/exports/share/applications',
    '/var/lib/snapd/desktop/applications',
  ];
  const list: Found[] = [];
  const seenFiles = new Set<string>();
  for (const folder of folders) {
    let files: string[];
    try {
      files = readdirSync(folder).filter((file) => file.endsWith('.desktop'));
    } catch {
      continue;
    }
    for (const file of files) {
      // A user's own file overrides the system one of the same name.
      if (seenFiles.has(file)) continue;
      seenFiles.add(file);
      let entry: ReturnType<typeof parseDesktopEntry>;
      try {
        entry = parseDesktopEntry(readFileSync(path.join(folder, file), 'utf8'));
      } catch {
        continue;
      }
      if (!entry) continue;
      const { command, args } = entry;
      list.push({
        id: file,
        name: entry.name,
        launch: {
          command,
          args: (url) => {
            const filled = args.map((word) => (/^%[uUfF]$/.test(word) ? url : word));
            return args.some((word) => /^%[uUfF]$/.test(word)) ? filled : [...filled, url];
          },
        },
      });
    }
  }
  return list;
}

/** Tests list their own browsers, as `[{ name, command }]`, so no real one starts. */
function testBrowsers(): Found[] | null {
  const value = app.isPackaged ? undefined : process.env['FIDGET_BROWSERS'];
  if (value === undefined) return null;
  const list = JSON.parse(value) as { name: string; command: string }[];
  return list.map(({ name, command }) => ({
    id: name,
    name,
    launch: { command, args: (url) => [url] },
  }));
}

async function findBrowsers(): Promise<Found[]> {
  const forTests = testBrowsers();
  if (forTests) return unique(forTests);
  try {
    if (process.platform === 'darwin') return unique(await macBrowsers());
    if (process.platform === 'win32') return unique(await windowsBrowsers());
    return unique(linuxBrowsers());
  } catch {
    return [];
  }
}

function browsers(): Promise<Found[]> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    cache = { at: Date.now(), list: findBrowsers() };
  }
  return cache.list;
}

export async function listBrowsers(): Promise<Browser[]> {
  return (await browsers()).map(({ id, name }) => ({ id, name }));
}

/** Opens a link in one of the browsers found; the id must come from that list. */
export async function openInBrowser(id: string, url: string): Promise<void> {
  const browser = (await browsers()).find((item) => item.id === id);
  if (!browser) throw new Error(`Unknown browser: ${id}`);
  spawn(browser.launch.command, browser.launch.args(url), {
    detached: true,
    stdio: 'ignore',
  }).unref();
}
