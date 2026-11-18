import {
  app,
  BrowserWindow,
  clipboard,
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
  imageTypes,
  IpcChannel,
  type ClaudeInstall,
  type RecentProject,
  type WindowContext,
} from '../shared/ipc';
import { layoutSchema } from '../shared/layout';
import { agentState } from './agent/agent-state';
import { detectClaude } from './agent/claude-detect';
import { claudeProvider } from './agent/claude/provider';
import {
  closeSession,
  deleteMemoryFile,
  deleteSession,
  interruptSession,
  loadSession,
  mcpAction,
  readAgentFile,
  remember,
  respondToRequest,
  revealAgentFile,
  sendToSession,
  externalSessions,
  sessionHistory,
  setSessionMode,
  setSessionModel,
  writeAgentFile,
} from './agent/sessions';
import { isExternalUrl } from './external-url';
import { applyMenu } from './menu';
import { listProjectFiles } from './projects/files';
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
const MAX_BASE64_IMAGE_LENGTH = 8 * 1024 * 1024;
const imagesSchema = z.array(
  z.object({ mediaType: z.enum(imageTypes), data: z.string().max(MAX_BASE64_IMAGE_LENGTH) }),
);
// Becomes a file name and a CLI argument.
const sessionIdSchema = z.uuid();
const sessionConfigSchema = z.object({
  mode: modeSchema,
  model: modelSchema,
  resume: z.boolean(),
});
const filePathSchema = z.string().min(1).max(4096);
const fileTextSchema = z.string().max(1_000_000);
const memoryTextSchema = z.string().trim().min(1).max(10_000);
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
  handle(IpcChannel.GetAgentCapabilities, () => claudeProvider.capabilities());
  handle(IpcChannel.GetAgentState, () => agentState.get());
  handle(IpcChannel.ListSessions, (event) => sessionHistory(requireProject(event)));
  handle(IpcChannel.ListExternalSessions, (event) => externalSessions(requireProject(event)));
  handle(IpcChannel.LoadSession, (event, sessionId: unknown) =>
    loadSession(requireProject(event), sessionIdSchema.parse(sessionId)),
  );
  handle(IpcChannel.RenameSession, (event, sessionId: unknown, title: unknown) => {
    const name = z.string().trim().min(1).max(200).parse(title);
    settings.renameSession(requireProject(event), sessionIdSchema.parse(sessionId), name);
  });
  listen(IpcChannel.CloseSession, (event, sessionId: unknown) => {
    closeSession(event.sender, sessionIdSchema.parse(sessionId));
  });
  handle(IpcChannel.DeleteSession, (event, sessionId: unknown) =>
    deleteSession(requireProject(event), sessionIdSchema.parse(sessionId)),
  );
  handle(IpcChannel.CopyResumeCommand, (event, sessionId: unknown) => {
    const id = sessionIdSchema.parse(sessionId);
    clipboard.writeText(`cd ${JSON.stringify(requireProject(event))} && claude --resume ${id}`);
  });
  handle(IpcChannel.ListProjectFiles, (event) => listProjectFiles(requireProject(event)));
  handle(
    IpcChannel.SendToAgent,
    (event, sessionId: unknown, text: unknown, images: unknown, config: unknown) => {
      const folder = requireProject(event);
      // The renderer gate is only UI; an untrusted folder must never start a session.
      if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
      return sendToSession(
        event.sender,
        folder,
        sessionIdSchema.parse(sessionId),
        z.string().parse(text),
        imagesSchema.parse(images),
        sessionConfigSchema.parse(config),
      );
    },
  );
  listen(IpcChannel.InterruptAgent, (event, sessionId: unknown) => {
    interruptSession(event.sender, sessionIdSchema.parse(sessionId));
  });
  listen(
    IpcChannel.RespondToAgent,
    (event, sessionId: unknown, requestId: unknown, response: unknown) => {
      respondToRequest(
        event.sender,
        sessionIdSchema.parse(sessionId),
        z.string().parse(requestId),
        responseSchema.parse(response),
      );
    },
  );
  listen(IpcChannel.SetAgentMode, (event, sessionId: unknown, mode: unknown) => {
    setSessionMode(event.sender, sessionIdSchema.parse(sessionId), modeSchema.parse(mode));
  });
  listen(IpcChannel.SetAgentModel, (event, sessionId: unknown, model: unknown) => {
    setSessionModel(event.sender, sessionIdSchema.parse(sessionId), modelSchema.parse(model));
  });
  handle(IpcChannel.ReadAgentFile, (event, file: unknown) =>
    readAgentFile(event.sender, filePathSchema.parse(file)),
  );
  handle(IpcChannel.WriteAgentFile, (event, file: unknown, text: unknown) =>
    writeAgentFile(event.sender, filePathSchema.parse(file), fileTextSchema.parse(text)),
  );
  handle(IpcChannel.DeleteMemory, (event, file: unknown) =>
    deleteMemoryFile(event.sender, filePathSchema.parse(file)),
  );
  handle(IpcChannel.McpAction, (event, sessionId: unknown, server: unknown, action: unknown) =>
    mcpAction(
      event.sender,
      sessionIdSchema.parse(sessionId),
      z.string().min(1).max(200).parse(server),
      z.enum(['reconnect', 'disable', 'enable']).parse(action),
    ),
  );
  handle(IpcChannel.RevealAgentFile, (event, file: unknown) =>
    revealAgentFile(event.sender, filePathSchema.parse(file)),
  );
  handle(IpcChannel.Remember, (event, sessionId: unknown, text: unknown) =>
    remember(event.sender, sessionIdSchema.parse(sessionId), memoryTextSchema.parse(text)),
  );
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
