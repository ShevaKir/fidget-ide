import { execFile } from 'node:child_process';
import { app, BrowserWindow, Menu, type WebContents } from 'electron';
import { IpcChannel } from '../shared/ipc';

/**
 * The macOS system dictation, started and stopped from the mic button (D-152, D-154).
 *
 * macOS has no event for "dictation ended", but while it listens it shows a small
 * window that belongs to this process. Main polls the window list while dictation
 * may be on, so the button turns back into a mic when the user stops it with Esc,
 * Fn or silence. `startDictation:` sent a second time stops it.
 */

const POLL_MS = 500;
/** How long the system has to show its window after the start; else it did not start. */
const START_GRACE_MS = 3000;
/** Menus sit at layer 101 and above, our own windows at 0; the dictation window in between. */
const MAX_PANEL_LAYER = 100;

interface TestHooks {
  /** Tests answer whether the system dictation window is on screen. */
  fidgetDictationShown?: () => boolean;
}

let owner: WebContents | null = null;
let startedAt = 0;
let seen = false;
let timer: NodeJS.Timeout | null = null;

function notify(active: boolean): void {
  if (owner && !owner.isDestroyed()) owner.send(IpcChannel.DictationChanged, active);
}

function finish(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  notify(false);
  owner = null;
  seen = false;
}

/** Window numbers of our own BrowserWindows, which are not the dictation window. */
function ownWindowNumbers(): number[] {
  return BrowserWindow.getAllWindows().map((window) =>
    Number(window.getMediaSourceId().split(':')[1]),
  );
}

function systemWindowShown(): Promise<boolean> {
  const hook = (globalThis as TestHooks).fidgetDictationShown;
  if (!app.isPackaged && hook) return Promise.resolve(hook());
  // JavaScript for Automation reads the window list without the screen recording permission.
  const script = `ObjC.import('CoreGraphics');
const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0))) || [];
JSON.stringify(all.filter((w) => w.kCGWindowOwnerPID === ${process.pid})
  .map((w) => [w.kCGWindowNumber, w.kCGWindowLayer]));`;
  return new Promise((resolve) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', script], (error, stdout) => {
      if (error) return resolve(false);
      try {
        const own = new Set(ownWindowNumbers());
        const windows = JSON.parse(stdout) as [number, number][];
        resolve(
          windows.some(([id, layer]) => !own.has(id) && layer > 0 && layer <= MAX_PANEL_LAYER),
        );
      } catch {
        resolve(false);
      }
    });
  });
}

function poll(): void {
  timer = setTimeout(() => {
    void systemWindowShown().then((shown) => {
      if (!owner) return;
      if (shown) seen = true;
      const gaveUp = !seen && Date.now() - startedAt > START_GRACE_MS;
      if ((seen && !shown) || gaveUp) finish();
      else poll();
    });
  }, POLL_MS);
}

/** Starts the dictation in the focused field, or stops it when it is on. */
export function toggleDictation(sender: WebContents): void {
  if (process.platform !== 'darwin') return;
  // The same action as "Start Dictation" in the Edit menu; a second one stops it.
  Menu.sendActionToFirstResponder('startDictation:');
  if (owner) {
    finish();
    return;
  }
  owner = sender;
  startedAt = Date.now();
  seen = false;
  notify(true);
  poll();
}
