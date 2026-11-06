import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { permissionModes } from '../shared/agent/events';
import { languages, resolveLanguage, type Language } from '../shared/i18n';
import {
  IpcChannel,
  type ClaudeInstall,
  type RecentProject,
  type WindowContext,
} from '../shared/ipc';
import { layoutSchema } from '../shared/layout';
import { detectClaude } from './agent/claude-detect';
import {
  interruptSession,
  respondToRequest,
  sendToSession,
  setSessionMode,
  setSessionModel,
} from './agent/sessions';
import { isExternalUrl } from './external-url';
import { applyMenu } from './menu';
import { removeRecent } from './projects/recents';
import { settings } from './settings';
import {
  allWindows,
  openProject,
  pickAndOpenProject,
  projectInfo,
  projectPathFor,
} from './windows';

const modeSchema = z.enum(permissionModes);
// Aliases or full model names only: this value becomes a CLI argument.
const modelSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9.-]*$/)
  .nullable();
const sessionConfigSchema = z.object({ mode: modeSchema, model: modelSchema });
const responseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('allow') }),
  z.object({ kind: z.literal('allowAlways') }),
  z.object({ kind: z.literal('deny'), message: z.string() }),
  z.object({ kind: z.literal('answer'), answers: z.record(z.string(), z.string()) }),
]);

export function currentLanguage(): Language {
  return settings.getLanguage() ?? resolveLanguage(app.getLocale());
}

/** Rejects IPC from anything but our own top-level page. */
function assertTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame.parent) throw new Error('IPC from an untrusted frame');

  const url = new URL(frame.url);
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  const trusted = devUrl
    ? url.origin === new URL(devUrl).origin
    : url.protocol === 'file:' && url.pathname.endsWith('/renderer/index.html');
  if (!trusted) throw new Error(`IPC from an untrusted page: ${frame.url}`);
}

function handle<Args extends unknown[], Result>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => Result,
): void {
  ipcMain.handle(channel, (event, ...args: Args) => {
    assertTrustedSender(event);
    return handler(event, ...args);
  });
}

function listen<Args extends unknown[]>(
  channel: string,
  handler: (event: IpcMainEvent, ...args: Args) => void,
): void {
  ipcMain.on(channel, (event, ...args: Args) => {
    assertTrustedSender(event);
    handler(event, ...args);
  });
}

function requireProject(event: IpcMainEvent | IpcMainInvokeEvent): string {
  const folder = projectPathFor(event.sender);
  if (!folder) throw new Error('This window has no project');
  return folder;
}

function getContext(event: IpcMainInvokeEvent): WindowContext {
  const folder = projectPathFor(event.sender);
  const language = currentLanguage();
  if (!folder) return { kind: 'launcher', language };
  return { kind: 'project', language, project: projectInfo(folder) };
}

function listRecents(): RecentProject[] {
  return settings.getRecents().map(({ path: folder, lastOpenedAt }) => ({
    path: folder,
    name: path.basename(folder),
    lastOpenedAt,
    missing: !existsSync(folder),
  }));
}

export function registerIpc(): void {
  let claude: Promise<ClaudeInstall | null> | null = null;

  handle(IpcChannel.GetContext, getContext);
  listen(IpcChannel.CloseWindow, (event) => BrowserWindow.fromWebContents(event.sender)?.close());
  handle(IpcChannel.ListRecents, listRecents);
  handle(IpcChannel.RemoveRecent, (_event, folder: unknown) => {
    settings.setRecents(removeRecent(settings.getRecents(), z.string().parse(folder)));
  });
  handle(IpcChannel.OpenFolderDialog, (event) =>
    pickAndOpenProject(BrowserWindow.fromWebContents(event.sender)),
  );
  handle(IpcChannel.OpenProject, (_event, folder: unknown) =>
    openProject(z.string().parse(folder)),
  );
  handle(IpcChannel.TrustProject, (event) => settings.trustProject(requireProject(event)));
  listen(IpcChannel.SaveLayout, (event, layout: unknown) => {
    settings.saveLayout(requireProject(event), layoutSchema.parse(layout));
  });
  handle(IpcChannel.GetClaude, () => (claude ??= detectClaude()));
  handle(IpcChannel.SendToAgent, (event, text: unknown, config: unknown) => {
    const folder = requireProject(event);
    // The renderer gate is only UI; an untrusted folder must never start a session.
    if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
    return sendToSession(
      event.sender,
      folder,
      z.string().min(1).parse(text),
      sessionConfigSchema.parse(config),
    );
  });
  listen(IpcChannel.InterruptAgent, (event) => interruptSession(event.sender));
  listen(IpcChannel.RespondToAgent, (event, requestId: unknown, response: unknown) => {
    respondToRequest(event.sender, z.string().parse(requestId), responseSchema.parse(response));
  });
  listen(IpcChannel.SetAgentMode, (event, mode: unknown) => {
    setSessionMode(event.sender, modeSchema.parse(mode));
  });
  listen(IpcChannel.SetAgentModel, (event, model: unknown) => {
    setSessionModel(event.sender, modelSchema.parse(model));
  });
  listen(IpcChannel.OpenExternal, (_event, url: unknown) => {
    if (isExternalUrl(url)) void shell.openExternal(url);
  });
  handle(IpcChannel.SetLanguage, async (_event, value: unknown) => {
    const language = z.enum(languages).parse(value);
    settings.setLanguage(language);
    await applyMenu(language);
    for (const window of allWindows()) {
      window.webContents.send(IpcChannel.LanguageChanged, language);
    }
  });
}
