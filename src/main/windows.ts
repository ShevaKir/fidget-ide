import { app, BrowserWindow, dialog, session, type WebContents } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLayout } from '../shared/layout';
import type { ProjectInfo } from '../shared/ipc';
import { stopSessionsOf } from './agent/sessions';
import { closeTerminalsOf } from './terminal/terminals';
import { touchRecent } from './projects/recents';
import { settings } from './settings';

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

/** Asks the running app for a new window: the Windows jump list and the Linux desktop action pass it. */
export const NEW_WINDOW_ARGUMENT = '--new-window';

let launcher: BrowserWindow | null = null;
let quitting = false;
const projectWindows = new Map<string, BrowserWindow>();

app.on('before-quit', () => {
  quitting = true;
});

export function hardenDefaultSession(): void {
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    // Only the microphone, for dictation in the app's own page (D-174).
    const microphone =
      permission === 'media' &&
      'mediaTypes' in details &&
      details.mediaTypes?.length === 1 &&
      details.mediaTypes[0] === 'audio';
    callback(microphone && details.isMainFrame && projectPathFor(contents) !== null);
  });
}

function createWindow(options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    backgroundColor: '#08090C',
    ...options,
    webPreferences: {
      preload: path.join(moduleDirectory, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // End-to-end tests open windows without taking focus from the user's own work.
  window.once('ready-to-show', () =>
    process.env.FIDGET_WINDOWS === 'inactive' ? window.showInactive() : window.show(),
  );
  // Chromium keeps zoom per origin and resets it on load, so it is set after every load.
  window.webContents.on('did-finish-load', () =>
    window.webContents.setZoomFactor(settings.getAppSettings().zoom),
  );
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    void window.loadFile(path.join(moduleDirectory, '../renderer/index.html'));
  }
  return window;
}

/** Windows the user never sees, such as the one that draws an artifact's picture. */
const hidden = new WeakSet<BrowserWindow>();

export function hideFromWindows(window: BrowserWindow): void {
  hidden.add(window);
}

export function allWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter((window) => !hidden.has(window));
}

export function openLauncher(): void {
  if (launcher) {
    launcher.focus();
    return;
  }
  launcher = createWindow({ width: 640, height: 520, minWidth: 480, minHeight: 400 });
  launcher.on('closed', () => {
    launcher = null;
  });
}

/** Opens one window per folder. Symlinks resolve to the same window. */
export async function openProject(folder: string): Promise<void> {
  const resolved = await realpath(folder);
  if (!(await stat(resolved)).isDirectory()) throw new Error(`Not a folder: ${resolved}`);

  // A quick session's folder is deleted later, so it stays out of the recent list (D-167).
  const scratch = resolved in settings.getScratch();
  if (!scratch) settings.setRecents(touchRecent(settings.getRecents(), resolved, Date.now()));

  const existing = projectWindows.get(resolved);
  if (existing) {
    existing.focus();
  } else {
    const window = createWindow({
      width: 1440,
      height: 1000,
      minWidth: 900,
      minHeight: 600,
      title: path.basename(resolved),
    });
    projectWindows.set(resolved, window);
    const { webContents } = window;
    webContents.once('destroyed', () => {
      stopSessionsOf(webContents);
      closeTerminalsOf(webContents);
    });
    window.on('closed', () => {
      projectWindows.delete(resolved);
      markScratchUsed(resolved);
      if (!quitting && allWindows().length === 0) openLauncher();
    });
  }
  launcher?.close();
}

/** A quick session's day starts when its window closes (D-167). */
function markScratchUsed(folder: string): void {
  const records = settings.getScratch();
  if (records[folder]) settings.setScratch({ ...records, [folder]: { lastActiveAt: Date.now() } });
}

export function isProjectOpen(folder: string): boolean {
  return projectWindows.has(folder);
}

export async function pickAndOpenProject(parent: BrowserWindow | null): Promise<void> {
  const options: Electron.OpenDialogOptions = { properties: ['openDirectory'] };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  const folder = result.filePaths[0];
  if (!result.canceled && folder) await openProject(folder);
}

export function projectPathFor(contents: WebContents): string | null {
  for (const [folder, window] of projectWindows) {
    if (window.webContents === contents) return folder;
  }
  return null;
}

export function projectInfo(folder: string): ProjectInfo {
  const record = settings.getProject(folder);
  return {
    path: folder,
    name: path.basename(folder),
    trusted: record.trusted === true,
    scratch: folder in settings.getScratch(),
    layout: parseLayout(record.layout),
    toolPlacement: settings.getToolPlacement(),
  };
}
