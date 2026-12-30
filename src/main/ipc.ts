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
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { permissionModes } from '../shared/agent/events';
import { toolIds } from '../shared/environment';
import { COMMIT_HASH } from '../shared/git';
import { environmentState, setGitIdentity } from './env/environment';
import {
  answerToolRun,
  continueToolRun,
  copyToolRunCode,
  openToolRunUrl,
  startToolRun,
  stopToolRun,
} from './env/tool-runs';
import { languages, resolveLanguage, type Language } from '../shared/i18n';
import {
  imageTypes,
  IpcChannel,
  MAX_CONVERTED_IMAGE_BYTES,
  type RecentProject,
  type WindowContext,
} from '../shared/ipc';
import { layoutSchema, toolPlacementSchema } from '../shared/layout';
import { agentState } from './agent/agent-state';
import { prepareImage } from './images/prepare';
import { claudeProvider } from './agent/claude/provider';
import {
  closeSession,
  deleteMemoryFile,
  deleteSession,
  interruptSession,
  sendNowToSession,
  loadSession,
  mcpAction,
  setRemoteControl,
  readAgentFile,
  remember,
  changePermissionRule,
  respondToRequest,
  revealAgentFile,
  sendToSession,
  externalSessions,
  sessionHistory,
  setSessionMode,
  setSessionModel,
  setAutocompact,
  writeAgentFile,
} from './agent/sessions';
import { listBrowsers, openInBrowser } from './browsers';
import { isExternalUrl, isWebUrl } from './external-url';
import { appSettingsSchema } from '../shared/app-settings';
import { claudeUpdate, currentInstall } from './agent/claude-update';
import { dictationLanguageSchema, MAX_DICTATION_CHUNK } from '../shared/dictation';
import {
  addDictationAudio,
  cancelDictation,
  finishDictation,
  startDictation,
} from './speech/dictation';
import { applyMenu } from './menu';
import { attention } from './notifications/attention';
import {
  fileVersions,
  listChanges,
  pendingHunks,
  revertFile,
  revertHunk,
  stageFiles,
  unstageFiles,
  commitStaged,
} from './projects/changes';
import { generateCommitMessage } from './projects/commit-message';
import { suggestGitignore } from './projects/gitignore';
import { commitDetails, commitFileVersions } from './projects/commit';
import { explainCode, explainCommit } from './projects/explain';
import { requestLanguageStats } from './projects/languages';
import {
  fetch,
  history,
  initDefaults,
  initRepository,
  pull,
  push,
  repositoryState,
} from './projects/repo';
import { hasProjectInstructions, listProjectFiles } from './projects/files';
import { envVariables, setEnvVariable } from './env/variables';
import { ENV_NAME_PATTERN, envLevels } from '../shared/env-variables';
import { gitStatus, lineChanges } from './projects/git';
import {
  copyEntry,
  createEntry,
  listFolder,
  readProjectBinary,
  readProjectFile,
  readProjectImage,
  renameEntry,
  resolveInside,
  trashEntry,
} from './projects/tree';
import { findOpenscad, renderScad } from './projects/openscad';
import { setWatched, watchGit } from './projects/watcher';
import {
  closeTerminal,
  openTerminal,
  resizeTerminal,
  resumeCommand,
  terminalBusy,
  writeTerminal,
  defaultShellLabel,
} from './terminal/terminals';
import { removeRecent } from './projects/recents';
import {
  addArtifact,
  artifactSnapshot,
  deleteProjectArtifact,
  hideArtifact,
  listArtifacts,
  listOtherArtifacts,
  refreshAccountArtifacts,
  removeArtifact,
} from './artifacts/artifacts';
import { deleteScratch, keepScratch, listScratch, newScratch } from './projects/scratch';
import { autocompactWindowSchema } from '../shared/agent/autocompact';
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
const ruleChangeSchema = z.object({
  action: z.enum(['add', 'remove']),
  behavior: z.enum(['allow', 'deny', 'ask']),
  rule: z.string().trim().min(1).max(500),
  scope: z.enum(['user', 'project', 'local']),
});
const terminalIdSchema = z.uuid();
const terminalSizeSchema = z.object({
  cols: z.number().int().min(1).max(1000),
  rows: z.number().int().min(1).max(1000),
});
const initOptionsSchema = z.object({
  branch: z.string().trim().min(1).max(250),
  gitignore: z.string().max(100_000),
  firstCommitMessage: z.string().max(10_000).nullable(),
});
const hunkSchema = z.object({
  header: z.string().max(1000),
  lines: z.array(z.string().max(100_000)).max(100_000),
});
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

/** Project-relative, `''` for the project folder; `resolveInside` checks where it leads. */
const relativePath = z.string().max(4096);
const relativePaths = z.array(relativePath).max(10_000);
const dictationChunk = z
  .instanceof(Float32Array)
  .refine((value) => value.length <= MAX_DICTATION_CHUNK);

function requireProject(event: IpcMainEvent | IpcMainInvokeEvent): string {
  const folder = projectPathFor(event.sender);
  if (!folder) throw new Error('This window has no project');
  return folder;
}

/** Like a session, the agent runs only in a trusted folder. */
function trustedProject(event: IpcMainInvokeEvent): string {
  const folder = requireProject(event);
  if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
  return folder;
}

const commitHash = z.string().regex(COMMIT_HASH);
/** A long answer fits; a renderer cannot fill the clipboard with gigabytes. */
const copiedText = z.string().max(10_000_000);
const gitIdentitySchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z
    .string()
    .trim()
    .min(3)
    .max(320)
    .regex(/^[^\s@]+@[^\s@]+$/),
});
/** From the top of the repository; git reads it from its objects, never from the disk. */
const repoPath = z.string().min(1).max(4096);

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
  handle(IpcChannel.NewScratch, () => newScratch());
  handle(IpcChannel.ListScratch, () => listScratch());
  handle(IpcChannel.DeleteScratch, (_event, folder: unknown) =>
    deleteScratch(z.string().parse(folder)),
  );
  handle(IpcChannel.KeepScratch, (event) => keepScratch(requireProject(event)));
  listen(IpcChannel.SaveLayout, (event, layout: unknown) => {
    settings.saveLayout(requireProject(event), layoutSchema.parse(layout));
  });
  handle(IpcChannel.GetClaude, () => currentInstall());
  handle(IpcChannel.GetClaudeUpdate, (_event, force: unknown) => claudeUpdate(force === true));
  handle(IpcChannel.GetEnvironment, () => environmentState());
  handle(IpcChannel.SetGitIdentity, (_event, identity: unknown) =>
    setGitIdentity(gitIdentitySchema.parse(identity)),
  );
  handle(IpcChannel.StartToolRun, (event, tool: unknown, kind: unknown, size: unknown) =>
    startToolRun(
      event.sender,
      z.enum(toolIds).parse(tool),
      z.enum(['install', 'signIn', 'update']).parse(kind),
      terminalSizeSchema.parse(size),
    ),
  );
  listen(IpcChannel.StopToolRun, (event, id: unknown) =>
    stopToolRun(event.sender, z.string().parse(id)),
  );
  listen(IpcChannel.ContinueToolRun, (event, id: unknown) =>
    continueToolRun(event.sender, z.string().parse(id)),
  );
  listen(IpcChannel.CopyToolRunCode, (event, id: unknown) =>
    copyToolRunCode(event.sender, z.string().parse(id)),
  );
  listen(IpcChannel.AnswerToolRun, (event, id: unknown, code: unknown) =>
    answerToolRun(
      event.sender,
      z.string().parse(id),
      z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{1,2000}$/)
        .parse(code),
    ),
  );
  handle(IpcChannel.OpenToolRunUrl, (event, id: unknown) =>
    openToolRunUrl(event.sender, z.string().parse(id)),
  );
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
  handle(IpcChannel.GetEnvVariables, (event) => envVariables(requireProject(event)));
  handle(IpcChannel.SetEnvVariable, (event, level: unknown, name: unknown, value: unknown) =>
    setEnvVariable(
      requireProject(event),
      z.enum(envLevels).parse(level),
      z.string().regex(ENV_NAME_PATTERN).max(200).parse(name),
      z.string().max(32_768).nullable().parse(value),
    ),
  );
  handle(IpcChannel.HasProjectInstructions, (event) =>
    hasProjectInstructions(requireProject(event)),
  );
  handle(IpcChannel.ListFolder, (event, folder: unknown) =>
    listFolder(requireProject(event), relativePath.parse(folder)),
  );
  handle(IpcChannel.GetGitStatus, (event) => gitStatus(requireProject(event)));
  handle(IpcChannel.ReadProjectFile, (event, file: unknown) =>
    readProjectFile(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.ReadProjectBinary, (event, file: unknown) =>
    readProjectBinary(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.RenderScad, (event, file: unknown) =>
    renderScad(resolveInside(requireProject(event), relativePath.parse(file))),
  );
  handle(IpcChannel.OpenInOpenscad, async (event, file: unknown) => {
    const target = resolveInside(requireProject(event), relativePath.parse(file));
    const openscad = findOpenscad();
    if (!openscad) throw new Error('OpenSCAD is not installed');
    // child_process, not execa (D-011): a detached editor that outlives Fidget IDE.
    spawn(openscad, [target], { detached: true, stdio: 'ignore' }).unref();
  });
  handle(IpcChannel.ReadProjectImage, (event, file: unknown) =>
    readProjectImage(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.PrepareImage, (_event, bytes: unknown) =>
    prepareImage(
      z
        .instanceof(Uint8Array)
        .refine((value) => value.length <= MAX_CONVERTED_IMAGE_BYTES)
        .parse(bytes),
    ),
  );
  handle(IpcChannel.GetLineChanges, (event, file: unknown) => {
    const root = requireProject(event);
    return lineChanges(root, resolveInside(root, relativePath.parse(file)));
  });
  listen(IpcChannel.SetWatchedFiles, (event, paths: unknown) => {
    setWatched(event.sender, requireProject(event), z.array(relativePath).max(2000).parse(paths));
  });
  handle(IpcChannel.CreateEntry, (event, folder: unknown, name: unknown, kind: unknown) =>
    createEntry(
      requireProject(event),
      relativePath.parse(folder),
      z.string().max(255).parse(name),
      z.enum(['file', 'folder']).parse(kind),
    ),
  );
  handle(IpcChannel.RenameEntry, (event, file: unknown, name: unknown) =>
    renameEntry(requireProject(event), relativePath.parse(file), z.string().max(255).parse(name)),
  );
  handle(IpcChannel.TrashEntry, (event, file: unknown) =>
    trashEntry(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.CopyEntry, (event, file: unknown, folder: unknown) =>
    copyEntry(requireProject(event), relativePath.parse(file), relativePath.parse(folder)),
  );
  handle(IpcChannel.OpenWithSystem, async (event, file: unknown) => {
    const error = await shell.openPath(
      resolveInside(requireProject(event), relativePath.parse(file)),
    );
    if (error) throw new Error(error);
  });
  handle(IpcChannel.RevealEntry, (event, file: unknown) => {
    shell.showItemInFolder(resolveInside(requireProject(event), relativePath.parse(file)));
  });
  handle(IpcChannel.CopyEntryPath, (event, file: unknown, absolute: unknown) => {
    const relative = relativePath.parse(file);
    const full = resolveInside(requireProject(event), relative);
    clipboard.writeText(z.boolean().parse(absolute) ? full : relative || '.');
  });
  handle(IpcChannel.ListChanges, (event) => listChanges(requireProject(event)));
  handle(IpcChannel.GetPendingHunks, (event, file: unknown) =>
    pendingHunks(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.GetFileVersions, (event, file: unknown) =>
    fileVersions(requireProject(event), relativePath.parse(file)),
  );
  handle(IpcChannel.RevertFile, async (event, file: unknown) => {
    const root = requireProject(event);
    const relative = relativePath.parse(file);
    // A file git does not know has no staged version: it goes to the trash (D-113).
    if (!(await revertFile(root, relative))) await trashEntry(root, relative);
  });
  handle(IpcChannel.RevertHunk, (event, file: unknown, hunk: unknown) =>
    revertHunk(requireProject(event), relativePath.parse(file), hunkSchema.parse(hunk)),
  );
  handle(IpcChannel.StageFiles, (event, files: unknown) =>
    stageFiles(requireProject(event), relativePaths.parse(files)),
  );
  handle(IpcChannel.UnstageFiles, (event, files: unknown) =>
    unstageFiles(requireProject(event), relativePaths.parse(files)),
  );
  handle(IpcChannel.GenerateCommitMessage, (event) => {
    const folder = requireProject(event);
    // Like a session, the agent runs only in a trusted folder.
    if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
    return generateCommitMessage(folder);
  });
  handle(IpcChannel.GetRepository, (event) => repositoryState(requireProject(event)));
  handle(IpcChannel.OpenTerminal, async (event, size: unknown, resumeSessionId: unknown) => {
    const folder = requireProject(event);
    // A shell runs anything, as a session does: only in a trusted folder.
    if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
    const { cols, rows } = terminalSizeSchema.parse(size);
    let command: string | undefined;
    if (resumeSessionId !== undefined) {
      const sessionId = sessionIdSchema.parse(resumeSessionId);
      const install = await claudeProvider.detect();
      if (!install) throw new Error('Claude Code is not installed');
      // Two processes on one history spoil it (D-104): Fidget's own stops first.
      closeSession(event.sender, sessionId);
      command = resumeCommand(install.path, sessionId);
    }
    return openTerminal(event.sender, { cwd: folder, cols, rows, ...(command ? { command } : {}) });
  });
  listen(IpcChannel.WriteTerminal, (event, id: unknown, data: unknown) => {
    writeTerminal(event.sender, terminalIdSchema.parse(id), z.string().max(1_000_000).parse(data));
  });
  listen(IpcChannel.ResizeTerminal, (event, id: unknown, size: unknown) => {
    const { cols, rows } = terminalSizeSchema.parse(size);
    resizeTerminal(event.sender, terminalIdSchema.parse(id), cols, rows);
  });
  listen(IpcChannel.CloseTerminal, (event, id: unknown) => {
    closeTerminal(event.sender, terminalIdSchema.parse(id));
  });
  handle(IpcChannel.IsTerminalBusy, (event, id: unknown) =>
    terminalBusy(event.sender, terminalIdSchema.parse(id)),
  );
  handle(IpcChannel.GetLanguageStats, (event) => requestLanguageStats(requireProject(event)));
  handle(IpcChannel.GetGitHistory, (event, skip: unknown) =>
    history(requireProject(event), z.number().int().min(0).max(10_000_000).parse(skip)),
  );
  handle(IpcChannel.GetCommit, (event, hash: unknown) =>
    commitDetails(requireProject(event), commitHash.parse(hash)),
  );
  handle(IpcChannel.GetCommitFileVersions, (event, hash: unknown, file: unknown, old: unknown) =>
    commitFileVersions(
      requireProject(event),
      commitHash.parse(hash),
      repoPath.parse(file),
      repoPath.optional().parse(old),
    ),
  );
  handle(IpcChannel.CopyCommitHash, (_event, hash: unknown) => {
    clipboard.writeText(commitHash.parse(hash));
  });
  handle(IpcChannel.ListArtifacts, (event) => listArtifacts(requireProject(event)));
  handle(IpcChannel.DeleteArtifact, (event, url: unknown) =>
    deleteProjectArtifact(trustedProject(event), z.string().max(2000).parse(url)),
  );
  handle(IpcChannel.ListOtherArtifacts, (event) => listOtherArtifacts(requireProject(event)));
  handle(IpcChannel.RefreshAccountArtifacts, (event) =>
    refreshAccountArtifacts(trustedProject(event)),
  );
  handle(IpcChannel.AddArtifact, (event, url: unknown) =>
    addArtifact(requireProject(event), z.string().max(2000).parse(url)),
  );
  handle(IpcChannel.RemoveArtifact, (event, url: unknown) =>
    removeArtifact(requireProject(event), z.string().max(2000).parse(url)),
  );
  handle(IpcChannel.GetArtifactSnapshot, (_event, url: unknown) =>
    artifactSnapshot(z.string().max(2000).parse(url)),
  );
  handle(IpcChannel.HideArtifact, (event, url: unknown) =>
    hideArtifact(requireProject(event), z.string().max(2000).parse(url)),
  );
  handle(IpcChannel.CopyText, (_event, text: unknown) => {
    clipboard.writeText(copiedText.parse(text));
  });
  handle(IpcChannel.ExplainCommit, (event, hash: unknown, language: unknown) =>
    explainCommit(trustedProject(event), commitHash.parse(hash), z.enum(languages).parse(language)),
  );
  handle(IpcChannel.ExplainCode, (event, file: unknown, hunk: unknown, language: unknown) =>
    explainCode(
      trustedProject(event),
      relativePath.parse(file),
      z.string().max(1_000_000).parse(hunk),
      z.enum(languages).parse(language),
    ),
  );
  handle(IpcChannel.GitPush, (event) => push(requireProject(event)));
  handle(IpcChannel.GitPull, (event) => pull(requireProject(event)));
  handle(IpcChannel.GitFetch, (event) => fetch(requireProject(event)));
  handle(IpcChannel.GetInitDefaults, (event) => initDefaults(requireProject(event)));
  handle(IpcChannel.InitRepository, async (event, options: unknown) => {
    const root = requireProject(event);
    await initRepository(root, initOptionsSchema.parse(options));
    // The new `.git` is watched from now on, so a commit in a terminal shows up too.
    watchGit(event.sender);
  });
  handle(IpcChannel.SuggestGitignore, (event) => {
    const folder = requireProject(event);
    // Like a session, the agent runs only in a trusted folder.
    if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
    return suggestGitignore(folder);
  });
  handle(IpcChannel.CommitStaged, (event, message: unknown) =>
    commitStaged(requireProject(event), z.string().max(100_000).parse(message)),
  );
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
  handle(
    IpcChannel.SetRemoteControl,
    (event, sessionId: unknown, enabled: unknown, config: unknown) => {
      const folder = requireProject(event);
      if (!settings.getProject(folder).trusted) throw new Error('This folder is not trusted');
      return setRemoteControl(
        event.sender,
        folder,
        sessionIdSchema.parse(sessionId),
        z.boolean().parse(enabled),
        sessionConfigSchema.parse(config),
      );
    },
  );
  handle(
    IpcChannel.SendNowToAgent,
    (event, sessionId: unknown, messageId: unknown, text: unknown) =>
      sendNowToSession(
        event.sender,
        sessionIdSchema.parse(sessionId),
        z.string().uuid().parse(messageId),
        z.string().min(1).parse(text),
      ),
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
    const parsed = modeSchema.parse(mode);
    setSessionMode(event.sender, sessionIdSchema.parse(sessionId), parsed);
    settings.setMode(requireProject(event), parsed);
  });
  listen(IpcChannel.SetAgentModel, (event, sessionId: unknown, model: unknown) => {
    setSessionModel(event.sender, sessionIdSchema.parse(sessionId), modelSchema.parse(model));
  });
  handle(IpcChannel.GetAgentMode, (event) => settings.getMode(requireProject(event)));
  handle(IpcChannel.GetAutocompact, (event) => settings.getAutocompact(requireProject(event)));
  handle(IpcChannel.SetAutocompact, (event, sessionId: unknown, window: unknown) =>
    setAutocompact(
      event.sender,
      requireProject(event),
      sessionIdSchema.nullable().parse(sessionId),
      autocompactWindowSchema.parse(window),
    ),
  );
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
  handle(IpcChannel.ChangePermissionRule, (event, sessionId: unknown, change: unknown) =>
    changePermissionRule(
      event.sender,
      sessionIdSchema.parse(sessionId),
      ruleChangeSchema.parse(change),
    ),
  );
  handle(IpcChannel.Remember, (event, sessionId: unknown, text: unknown) =>
    remember(event.sender, sessionIdSchema.parse(sessionId), memoryTextSchema.parse(text)),
  );
  listen(IpcChannel.OpenExternal, (_event, url: unknown) => {
    if (isExternalUrl(url)) void shell.openExternal(url);
  });
  handle(IpcChannel.ListBrowsers, () => listBrowsers());
  handle(IpcChannel.OpenInBrowser, (_event, id: unknown, url: unknown) => {
    if (!isWebUrl(url)) throw new Error('Only http and https links open in a browser');
    return openInBrowser(z.string().parse(id), url);
  });
  handle(IpcChannel.StartDictation, (event, language: unknown) =>
    startDictation(event.sender, dictationLanguageSchema.parse(language)),
  );
  listen(IpcChannel.DictationAudio, (event, samples: unknown) =>
    addDictationAudio(event.sender, dictationChunk.parse(samples)),
  );
  handle(IpcChannel.FinishDictation, (event) => finishDictation(event.sender));
  listen(IpcChannel.CancelDictation, (event) => cancelDictation(event.sender));
  listen(IpcChannel.SetToolPlacement, (event, value: unknown) => {
    const placement = toolPlacementSchema.parse(value);
    settings.setToolPlacement(placement);
    for (const window of allWindows()) {
      if (window.webContents !== event.sender) {
        window.webContents.send(IpcChannel.ToolPlacementChanged, placement);
      }
    }
  });
  handle(IpcChannel.GetAppSettings, () => settings.getAppSettings());
  handle(IpcChannel.GetDefaultShell, () => defaultShellLabel());
  handle(IpcChannel.SetAppSettings, (_event, value: unknown) => {
    const next = appSettingsSchema.parse(value);
    settings.setAppSettings(next);
    attention.settingsChanged();
    for (const window of allWindows()) {
      window.webContents.setZoomFactor(next.zoom);
      window.webContents.send(IpcChannel.AppSettingsChanged, next);
    }
  });
  handle(IpcChannel.SetLanguage, async (_event, value: unknown) => {
    const language = z.enum(languages).parse(value);
    settings.setLanguage(language);
    await applyMenu(language);
    await attention.setLanguage(language);
    for (const window of allWindows()) {
      window.webContents.send(IpcChannel.LanguageChanged, language);
    }
  });
}
