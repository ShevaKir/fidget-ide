import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fakeClaude = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));
const fakeBrowser = fileURLToPath(new URL('./fake-browser.mjs', import.meta.url));

export interface Harness {
  root: string;
  userData: string;
  claudeLog: string;
  folder(name: string): string;
  link(name: string, target: string): string;
  cleanup(): void;
}

export function createHarness(): Harness {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'fidget-e2e-')));
  return {
    root,
    userData: path.join(root, 'user-data'),
    claudeLog: path.join(root, 'claude.log'),
    folder(name) {
      const folder = path.join(root, name);
      mkdirSync(folder, { recursive: true });
      return folder;
    },
    link(name, target) {
      const link = path.join(root, name);
      symlinkSync(target, link);
      return link;
    },
    // The app may still be writing its last files there right after it closes.
    cleanup: () => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}

interface LaunchOptions {
  claudePath?: string;
  env?: Record<string, string>;
  /** Chromium switches, such as a file in place of the microphone. */
  args?: string[];
  /** Keeps Launcher's first-run setup; other tests start with it skipped (D-149). */
  setup?: boolean;
}

export async function launch(
  harness: Harness,
  { claudePath = fakeClaude, env = {}, args = [], setup = false }: LaunchOptions = {},
): Promise<ElectronApplication> {
  const config = path.join(harness.userData, 'config.json');
  if (!setup && !existsSync(config)) {
    mkdirSync(harness.userData, { recursive: true });
    writeFileSync(config, JSON.stringify({ setupDismissed: true }));
  }
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${harness.userData}`, ...args],
    env: {
      ...(process.env as Record<string, string>),
      FIDGET_CLAUDE_PATH: claudePath,
      FAKE_CLAUDE_LOG: harness.claudeLog,
      // Keeps the user's running `claude` processes out of the tests.
      FIDGET_CLAUDE_SESSIONS: path.join(harness.root, 'claude-sessions'),
      // Notifications are recorded for tests to read instead of popping up on the desktop.
      FIDGET_NOTIFICATIONS: 'record',
      // Windows show without taking focus, so tests can run while the user works.
      FIDGET_WINDOWS: 'inactive',
      // "Open in…" on a link lists two stand-ins that write the link down; no real browser opens.
      FIDGET_BROWSERS: JSON.stringify([
        { name: 'Test Browser', command: fakeBrowser },
        { name: 'Other Browser', command: fakeBrowser },
      ]),
      FAKE_BROWSER_LOG: path.join(harness.root, 'browser.log'),
      // Rules saved "for all projects" go here, never into the user's own ~/.claude.
      // The real CLI keeps its login there, so live tests keep the user's folder.
      ...(claudePath === fakeClaude
        ? {
            CLAUDE_CONFIG_DIR: path.join(harness.root, 'claude-config'),
            // The update check never leaves the machine in tests; the fake CLI is current.
            FIDGET_CLAUDE_LATEST: '9.9.9',
            FAKE_CLAUDE_VERSION_FILE: path.join(harness.root, 'claude-version'),
            // The environment section looks for tools here, not on the machine's PATH, and
            // finds no Chrome: a test puts in the tools it needs.
            FIDGET_ENV_PATH: path.join(harness.root, 'tools'),
            FIDGET_CHROME_PATH: '',
          }
        : {}),
      ...env,
    },
  });
  // The real mouse over a test window moves its hover away from where the test points,
  // and hints and hovers then fail at random. Playwright's input does not go through the OS.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.setIgnoreMouseEvents(true);
    electronApp.on('browser-window-created', (_event, window) => window.setIgnoreMouseEvents(true));
  });
  return app;
}

/** Answers the native folder dialog, which tests cannot click. */
export async function stubFolderDialog(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [filePath],
    })) as typeof dialog.showOpenDialog;
  }, folder);
}

export async function openFromLauncher(
  app: ElectronApplication,
  launcher: Page,
  folder: string,
): Promise<Page> {
  await stubFolderDialog(app, folder);
  const [project] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: 'Open folder' }).click(),
  ]);
  await project.waitForLoadState();
  return project;
}

export async function openTrusted(
  app: ElectronApplication,
  launcher: Page,
  folder: string,
): Promise<Page> {
  const project = await openFromLauncher(app, launcher, folder);
  await project.getByRole('button', { name: 'Trust and open' }).click();
  await project.getByRole('tablist', { name: 'Open tabs' }).waitFor();
  return project;
}

export function claudeLog(harness: Harness): Record<string, unknown>[] {
  if (!existsSync(harness.claudeLog)) return [];
  return readFileSync(harness.claudeLog, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Collects browser-side failures, including CSP violations. */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}
