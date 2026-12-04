import { execFile } from 'node:child_process';
import { app, BrowserWindow, Menu, WebContentsView, type WebContents } from 'electron';
import { IpcChannel } from '../shared/ipc';

/**
 * The macOS system dictation, started and stopped from the mic button (D-152, D-154).
 *
 * macOS has no event for "dictation ended". While it listens, Window Server keeps two
 * small windows at the top layer around the cursor for the whole dictation; the panel
 * with the mic and the language, which belongs to this process, comes and goes while
 * the user speaks. Main polls the window list while dictation may be on and treats
 * either as "listening", so the button turns back into a mic when the user stops it
 * with Esc, Fn or silence. A second `startDictation:` does not stop it while the user
 * speaks; taking the focus from the field for a moment does (see stopIn).
 * Facts: docs/research/macos-dictation.md.
 */

const POLL_MS = 500;
/** How long the system has to show its window after the start; else it did not start. */
const START_GRACE_MS = 3000;
/** Menus sit at layer 101 and above, our own windows at 0; the dictation panel in between. */
const MAX_PANEL_LAYER = 100;
/** The cursor windows of the dictation: Window Server, near the top layer, about 29×28. */
const CURSOR_MIN_LAYER = 2_000_000_000;
const CURSOR_MAX_SIZE = 64;
/** Polls in a row without any dictation window before the button gives up. */
const MISSES_TO_END = 2;
/** How long the field stays without focus so the dictation lets go of it. */
const BLUR_MS = 100;

interface TestHooks {
  /** Tests answer whether the system dictation window is on screen. */
  fidgetDictationShown?: () => boolean;
}

let owner: WebContents | null = null;
let startedAt = 0;
let seen = false;
let misses = 0;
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
  misses = 0;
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
JSON.stringify(all.filter((w) => w.kCGWindowOwnerPID === ${process.pid} || w.kCGWindowOwnerName === 'Window Server')
  .map((w) => [w.kCGWindowOwnerPID, w.kCGWindowNumber, w.kCGWindowLayer, w.kCGWindowBounds.Width, w.kCGWindowBounds.Height]));`;
  return new Promise((resolve) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', script], (error, stdout) => {
      if (error) return resolve(false);
      try {
        const own = new Set(ownWindowNumbers());
        const windows = JSON.parse(stdout) as [number, number, number, number, number][];
        resolve(
          windows.some(([pid, id, layer, width, height]) =>
            pid === process.pid
              ? !own.has(id) && layer > 0 && layer <= MAX_PANEL_LAYER
              : layer >= CURSOR_MIN_LAYER && width <= CURSOR_MAX_SIZE && height <= CURSOR_MAX_SIZE,
          ),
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
      misses = shown ? 0 : misses + 1;
      const gaveUp = !seen && Date.now() - startedAt > START_GRACE_MS;
      if ((seen && misses >= MISSES_TO_END) || gaveUp) finish();
      else poll();
    });
  }, POLL_MS);
}

/**
 * The dictation ends when its field loses the focus. A blank 1×1 view inside the same
 * window takes the focus for a moment and gives it back, so the window stays active
 * and does not blink, as it would if the whole window lost the focus.
 */
function stopIn(contents: WebContents): void {
  const window = BrowserWindow.fromWebContents(contents);
  if (!window) return;
  const blank = new WebContentsView();
  blank.setBounds({ x: 0, y: 0, width: 1, height: 1 });
  window.contentView.addChildView(blank);
  const giveBack = () => {
    if (!contents.isDestroyed()) contents.focus();
    if (!window.isDestroyed()) window.contentView.removeChildView(blank);
    blank.webContents.close();
  };
  // A blank page, as in the check on a real dictation: an empty view may not take the focus.
  void blank.webContents
    .loadURL('about:blank')
    .then(() => {
      blank.webContents.focus();
      setTimeout(giveBack, BLUR_MS);
    })
    .catch(giveBack);
}

/** Starts the dictation in the focused field, or stops it when it is on. */
export function toggleDictation(sender: WebContents): void {
  if (process.platform !== 'darwin') return;
  if (owner) {
    stopIn(owner);
    finish();
    return;
  }
  // The same action as "Start Dictation" in the Edit menu.
  Menu.sendActionToFirstResponder('startDictation:');
  owner = sender;
  startedAt = Date.now();
  seen = false;
  notify(true);
  poll();
}
