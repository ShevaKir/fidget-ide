import { app, BrowserWindow, protocol, session, type Session } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hideFromWindows } from '../windows';
import { isPage, mayLoad, PAGE_CSP, pageFile } from './page-policy';

const SCHEME = 'fidget-page';
const WIDTH = 1200;
const HEIGHT = 750;
const JPEG_QUALITY = 82;
/** claude.ai's own limit for a page. */
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const LOAD_MS = 10_000;
/** After the load, for fonts, charts and the start of animations. */
const SETTLE_MS = 1000;

// Must run before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** Pages being drawn, by the host of their address. */
const pages = new Map<string, string>();
let pageSession: Session | null = null;

async function respond(request: Request): Promise<Response> {
  const missing = new Response(null, { status: 404 });
  const { host, pathname } = new URL(request.url);
  const page = pages.get(host);
  const found = page ? pageFile(page, pathname) : null;
  if (!page || !found) return missing;
  try {
    // A link inside the folder must not lead out of it.
    const file = await realpath(found.file);
    const inside = path.relative(path.dirname(page), file).split(path.sep);
    if (!pageFile(page, inside.map(encodeURIComponent).join('/'))) return missing;
    if ((await stat(file)).size > MAX_FILE_BYTES) return missing;
    return new Response(new Uint8Array(await readFile(file)), {
      headers: { 'content-type': found.type, 'content-security-policy': PAGE_CSP },
    });
  } catch {
    return missing;
  }
}

/** Lives in memory, apart from the app's own session: no permissions, downloads or cookies. */
function sessionForPages(): Session {
  if (pageSession) return pageSession;
  const created = session.fromPartition('artifact-pages');
  created.protocol.handle(SCHEME, respond);
  created.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  created.setPermissionCheckHandler(() => false);
  created.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: !mayLoad(url, SCHEME) }),
  );
  created.on('will-download', (event) => event.preventDefault());
  pageSession = created;
  return created;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Draws the top of a page in a window nobody sees. The page is the agent's work, so it gets
 * no preload, no Node.js, no app session and no way to send anything out.
 */
async function draw(file: string): Promise<Buffer> {
  const host = randomUUID();
  pages.set(host, await realpath(file));
  const window = new BrowserWindow({
    show: false,
    width: WIDTH,
    height: HEIGHT,
    useContentSize: true,
    webPreferences: {
      session: sessionForPages(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      disableDialogs: true,
      offscreen: { deviceScaleFactor: 2 },
    },
  });
  hideFromWindows(window);
  const { webContents } = window;
  webContents.setAudioMuted(true);
  webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());

  async function capture(): Promise<Buffer> {
    const name = encodeURIComponent(path.basename(pages.get(host) ?? ''));
    // A slow CDN keeps the page loading: what is there by then is still a picture.
    await Promise.race([webContents.loadURL(`${SCHEME}://${host}/${name}`), wait(LOAD_MS)]);
    await wait(SETTLE_MS);
    const image = await webContents.capturePage();
    if (image.isEmpty()) throw new Error('The page drew nothing');
    return image.toJPEG(JPEG_QUALITY);
  }

  try {
    // A page stuck in a loop never answers.
    return await Promise.race([
      capture(),
      wait(LOAD_MS + SETTLE_MS * 4).then(() => {
        throw new Error('The page took too long to draw');
      }),
    ]);
  } finally {
    pages.delete(host);
    if (!window.isDestroyed()) window.destroy();
  }
}

function snapshotPath(url: string): string {
  const name = createHash('sha256').update(url).digest('hex');
  return path.join(app.getPath('userData'), 'artifact-snapshots', `${name}.jpg`);
}

/** One page at a time: each one is a whole browser window. */
let last: Promise<unknown> = Promise.resolve();

/** Draws the artifact's local page and keeps the picture; false when it has no such page. */
export function takeSnapshot(url: string, file: string): Promise<boolean> {
  const next = last.then(async () => {
    if (!isPage(file)) return false;
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || info.size > MAX_FILE_BYTES) return false;
    const target = snapshotPath(url);
    const image = await draw(file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, image);
    return true;
  });
  last = next.catch(() => undefined);
  return next;
}

export async function readSnapshot(url: string): Promise<string | null> {
  const image = await readFile(snapshotPath(url)).catch(() => null);
  return image && `data:image/jpeg;base64,${image.toString('base64')}`;
}

export async function dropSnapshot(url: string): Promise<void> {
  await rm(snapshotPath(url), { force: true });
}
