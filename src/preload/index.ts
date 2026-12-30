import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings } from '../shared/app-settings';
import type { ToolRun } from '../shared/environment';
import type { Language } from '../shared/i18n';
import type { FilesChangedEvent } from '../shared/files';
import type { ToolPlacement } from '../shared/layout';
import type { TerminalEvent } from '../shared/terminal';
import {
  IpcChannel,
  type AgentState,
  type ArtifactsState,
  type ClaudeChange,
  type FidgetApi,
  type MenuCommand,
  type SessionEvent,
} from '../shared/ipc';

const api: FidgetApi = {
  getContext: () => ipcRenderer.invoke(IpcChannel.GetContext),
  closeWindow: () => ipcRenderer.send(IpcChannel.CloseWindow),
  listRecents: () => ipcRenderer.invoke(IpcChannel.ListRecents),
  removeRecent: (path) => ipcRenderer.invoke(IpcChannel.RemoveRecent, path),
  openFolderDialog: () => ipcRenderer.invoke(IpcChannel.OpenFolderDialog),
  openProject: (path) => ipcRenderer.invoke(IpcChannel.OpenProject, path),
  trustProject: () => ipcRenderer.invoke(IpcChannel.TrustProject),
  newScratch: () => ipcRenderer.invoke(IpcChannel.NewScratch),
  listScratch: () => ipcRenderer.invoke(IpcChannel.ListScratch),
  deleteScratch: (path) => ipcRenderer.invoke(IpcChannel.DeleteScratch, path),
  keepScratch: () => ipcRenderer.invoke(IpcChannel.KeepScratch),
  saveLayout: (layout) => ipcRenderer.send(IpcChannel.SaveLayout, layout),
  getClaude: () => ipcRenderer.invoke(IpcChannel.GetClaude),
  getClaudeUpdate: (force) => ipcRenderer.invoke(IpcChannel.GetClaudeUpdate, force === true),
  getEnvironment: () => ipcRenderer.invoke(IpcChannel.GetEnvironment),
  setGitIdentity: (identity) => ipcRenderer.invoke(IpcChannel.SetGitIdentity, identity),
  startToolRun: (tool, kind, size) => ipcRenderer.invoke(IpcChannel.StartToolRun, tool, kind, size),
  onToolRunChanged: (listener) => {
    const handler = (_event: unknown, run: ToolRun) => listener(run);
    ipcRenderer.on(IpcChannel.ToolRunChanged, handler);
    return () => ipcRenderer.off(IpcChannel.ToolRunChanged, handler);
  },
  stopToolRun: (id) => ipcRenderer.send(IpcChannel.StopToolRun, id),
  continueToolRun: (id) => ipcRenderer.send(IpcChannel.ContinueToolRun, id),
  copyToolRunCode: (id) => ipcRenderer.send(IpcChannel.CopyToolRunCode, id),
  answerToolRun: (id, code) => ipcRenderer.send(IpcChannel.AnswerToolRun, id, code),
  openToolRunUrl: (id) => ipcRenderer.invoke(IpcChannel.OpenToolRunUrl, id),
  onEnvironmentChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(IpcChannel.EnvironmentChanged, handler);
    return () => ipcRenderer.off(IpcChannel.EnvironmentChanged, handler);
  },
  onClaudeChanged: (listener) => {
    const handler = (_event: unknown, change: ClaudeChange) => listener(change);
    ipcRenderer.on(IpcChannel.ClaudeChanged, handler);
    return () => ipcRenderer.off(IpcChannel.ClaudeChanged, handler);
  },
  getAgentCapabilities: () => ipcRenderer.invoke(IpcChannel.GetAgentCapabilities),
  listSessions: () => ipcRenderer.invoke(IpcChannel.ListSessions),
  listExternalSessions: () => ipcRenderer.invoke(IpcChannel.ListExternalSessions),
  loadSession: (sessionId) => ipcRenderer.invoke(IpcChannel.LoadSession, sessionId),
  renameSession: (sessionId, title) =>
    ipcRenderer.invoke(IpcChannel.RenameSession, sessionId, title),
  closeSession: (sessionId) => ipcRenderer.send(IpcChannel.CloseSession, sessionId),
  deleteSession: (sessionId) => ipcRenderer.invoke(IpcChannel.DeleteSession, sessionId),
  copyResumeCommand: (sessionId) => ipcRenderer.invoke(IpcChannel.CopyResumeCommand, sessionId),
  listProjectFiles: () => ipcRenderer.invoke(IpcChannel.ListProjectFiles),
  hasProjectInstructions: () => ipcRenderer.invoke(IpcChannel.HasProjectInstructions),
  getEnvVariables: () => ipcRenderer.invoke(IpcChannel.GetEnvVariables),
  setEnvVariable: (level, name, value) =>
    ipcRenderer.invoke(IpcChannel.SetEnvVariable, level, name, value),
  listFolder: (path) => ipcRenderer.invoke(IpcChannel.ListFolder, path),
  getGitStatus: () => ipcRenderer.invoke(IpcChannel.GetGitStatus),
  readProjectFile: (path) => ipcRenderer.invoke(IpcChannel.ReadProjectFile, path),
  getLineChanges: (path) => ipcRenderer.invoke(IpcChannel.GetLineChanges, path),
  readProjectImage: (path) => ipcRenderer.invoke(IpcChannel.ReadProjectImage, path),
  prepareImage: (bytes) => ipcRenderer.invoke(IpcChannel.PrepareImage, bytes),
  readProjectBinary: (path) => ipcRenderer.invoke(IpcChannel.ReadProjectBinary, path),
  renderScad: (path) => ipcRenderer.invoke(IpcChannel.RenderScad, path),
  openInOpenscad: (path) => ipcRenderer.invoke(IpcChannel.OpenInOpenscad, path),
  setWatchedFiles: (paths) => ipcRenderer.send(IpcChannel.SetWatchedFiles, paths),
  onFilesChanged: (listener) => {
    const handler = (_event: unknown, change: FilesChangedEvent) => listener(change);
    ipcRenderer.on(IpcChannel.FilesChanged, handler);
    return () => ipcRenderer.off(IpcChannel.FilesChanged, handler);
  },
  createEntry: (folder, name, kind) =>
    ipcRenderer.invoke(IpcChannel.CreateEntry, folder, name, kind),
  renameEntry: (path, name) => ipcRenderer.invoke(IpcChannel.RenameEntry, path, name),
  trashEntry: (path) => ipcRenderer.invoke(IpcChannel.TrashEntry, path),
  copyEntry: (path, folder) => ipcRenderer.invoke(IpcChannel.CopyEntry, path, folder),
  openWithSystem: (path) => ipcRenderer.invoke(IpcChannel.OpenWithSystem, path),
  revealEntry: (path) => ipcRenderer.invoke(IpcChannel.RevealEntry, path),
  copyEntryPath: (path, absolute) => ipcRenderer.invoke(IpcChannel.CopyEntryPath, path, absolute),
  listChanges: () => ipcRenderer.invoke(IpcChannel.ListChanges),
  getPendingHunks: (path) => ipcRenderer.invoke(IpcChannel.GetPendingHunks, path),
  getFileVersions: (path) => ipcRenderer.invoke(IpcChannel.GetFileVersions, path),
  revertFile: (path) => ipcRenderer.invoke(IpcChannel.RevertFile, path),
  revertHunk: (path, hunk) => ipcRenderer.invoke(IpcChannel.RevertHunk, path, hunk),
  stageFiles: (paths) => ipcRenderer.invoke(IpcChannel.StageFiles, paths),
  unstageFiles: (paths) => ipcRenderer.invoke(IpcChannel.UnstageFiles, paths),
  commitStaged: (message) => ipcRenderer.invoke(IpcChannel.CommitStaged, message),
  generateCommitMessage: () => ipcRenderer.invoke(IpcChannel.GenerateCommitMessage),
  getRepository: () => ipcRenderer.invoke(IpcChannel.GetRepository),
  getGitHistory: (skip) => ipcRenderer.invoke(IpcChannel.GetGitHistory, skip),
  getCommit: (hash) => ipcRenderer.invoke(IpcChannel.GetCommit, hash),
  getCommitFileVersions: (hash, path, oldPath) =>
    ipcRenderer.invoke(IpcChannel.GetCommitFileVersions, hash, path, oldPath),
  explainCommit: (hash, language) => ipcRenderer.invoke(IpcChannel.ExplainCommit, hash, language),
  copyCommitHash: (hash) => ipcRenderer.invoke(IpcChannel.CopyCommitHash, hash),
  copyText: (text) => ipcRenderer.invoke(IpcChannel.CopyText, text),
  explainCode: (path, hunk, language) =>
    ipcRenderer.invoke(IpcChannel.ExplainCode, path, hunk, language),
  getLanguageStats: () => ipcRenderer.invoke(IpcChannel.GetLanguageStats),
  openTerminal: (size, resumeSessionId) =>
    ipcRenderer.invoke(IpcChannel.OpenTerminal, size, resumeSessionId),
  writeTerminal: (id, data) => ipcRenderer.send(IpcChannel.WriteTerminal, id, data),
  resizeTerminal: (id, size) => ipcRenderer.send(IpcChannel.ResizeTerminal, id, size),
  closeTerminal: (id) => ipcRenderer.send(IpcChannel.CloseTerminal, id),
  isTerminalBusy: (id) => ipcRenderer.invoke(IpcChannel.IsTerminalBusy, id),
  onTerminalEvent: (listener) => {
    const handler = (_event: unknown, change: TerminalEvent) => listener(change);
    ipcRenderer.on(IpcChannel.TerminalEvent, handler);
    return () => ipcRenderer.off(IpcChannel.TerminalEvent, handler);
  },
  onMenuCommand: (listener) => {
    const handler = (_event: unknown, command: MenuCommand) => listener(command);
    ipcRenderer.on(IpcChannel.MenuCommand, handler);
    return () => ipcRenderer.off(IpcChannel.MenuCommand, handler);
  },
  gitPush: () => ipcRenderer.invoke(IpcChannel.GitPush),
  gitPull: () => ipcRenderer.invoke(IpcChannel.GitPull),
  gitFetch: () => ipcRenderer.invoke(IpcChannel.GitFetch),
  getInitDefaults: () => ipcRenderer.invoke(IpcChannel.GetInitDefaults),
  initRepository: (options) => ipcRenderer.invoke(IpcChannel.InitRepository, options),
  suggestGitignore: () => ipcRenderer.invoke(IpcChannel.SuggestGitignore),
  sendToAgent: (sessionId, text, images, config) =>
    ipcRenderer.invoke(IpcChannel.SendToAgent, sessionId, text, images, config),
  respondToAgent: (sessionId, requestId, response) =>
    ipcRenderer.send(IpcChannel.RespondToAgent, sessionId, requestId, response),
  setAgentMode: (sessionId, mode) => ipcRenderer.send(IpcChannel.SetAgentMode, sessionId, mode),
  setAgentModel: (sessionId, model) => ipcRenderer.send(IpcChannel.SetAgentModel, sessionId, model),
  getAgentMode: () => ipcRenderer.invoke(IpcChannel.GetAgentMode),
  getAutocompact: () => ipcRenderer.invoke(IpcChannel.GetAutocompact),
  setAutocompact: (sessionId, window) =>
    ipcRenderer.invoke(IpcChannel.SetAutocompact, sessionId, window),
  onAgentEvent: (listener) => {
    const handler = (_event: unknown, sessionEvent: SessionEvent) => listener(sessionEvent);
    ipcRenderer.on(IpcChannel.AgentEvent, handler);
    return () => ipcRenderer.off(IpcChannel.AgentEvent, handler);
  },
  getAgentState: () => ipcRenderer.invoke(IpcChannel.GetAgentState),
  onAgentStateChanged: (listener) => {
    const handler = (_event: unknown, state: AgentState) => listener(state);
    ipcRenderer.on(IpcChannel.AgentStateChanged, handler);
    return () => ipcRenderer.off(IpcChannel.AgentStateChanged, handler);
  },
  interruptAgent: (sessionId) => ipcRenderer.send(IpcChannel.InterruptAgent, sessionId),
  sendNowToAgent: (sessionId, messageId, text) =>
    ipcRenderer.invoke(IpcChannel.SendNowToAgent, sessionId, messageId, text),
  readAgentFile: (path) => ipcRenderer.invoke(IpcChannel.ReadAgentFile, path),
  writeAgentFile: (path, text) => ipcRenderer.invoke(IpcChannel.WriteAgentFile, path, text),
  deleteMemory: (path) => ipcRenderer.invoke(IpcChannel.DeleteMemory, path),
  setRemoteControl: (sessionId, enabled, config) =>
    ipcRenderer.invoke(IpcChannel.SetRemoteControl, sessionId, enabled, config),
  mcpAction: (sessionId, server, action) =>
    ipcRenderer.invoke(IpcChannel.McpAction, sessionId, server, action),
  revealAgentFile: (path) => ipcRenderer.invoke(IpcChannel.RevealAgentFile, path),
  remember: (sessionId, text) => ipcRenderer.invoke(IpcChannel.Remember, sessionId, text),
  changePermissionRule: (sessionId, change) =>
    ipcRenderer.invoke(IpcChannel.ChangePermissionRule, sessionId, change),
  listArtifacts: () => ipcRenderer.invoke(IpcChannel.ListArtifacts),
  deleteArtifact: (url) => ipcRenderer.invoke(IpcChannel.DeleteArtifact, url),
  listOtherArtifacts: () => ipcRenderer.invoke(IpcChannel.ListOtherArtifacts),
  refreshAccountArtifacts: () => ipcRenderer.invoke(IpcChannel.RefreshAccountArtifacts),
  addArtifact: (url) => ipcRenderer.invoke(IpcChannel.AddArtifact, url),
  removeArtifact: (url) => ipcRenderer.invoke(IpcChannel.RemoveArtifact, url),
  hideArtifact: (url) => ipcRenderer.invoke(IpcChannel.HideArtifact, url),
  getArtifactSnapshot: (url) => ipcRenderer.invoke(IpcChannel.GetArtifactSnapshot, url),
  onArtifactsChanged: (listener) => {
    const handler = (_event: unknown, state: ArtifactsState) => listener(state);
    ipcRenderer.on(IpcChannel.ArtifactsChanged, handler);
    return () => ipcRenderer.off(IpcChannel.ArtifactsChanged, handler);
  },
  openExternal: (url) => ipcRenderer.send(IpcChannel.OpenExternal, url),
  listBrowsers: () => ipcRenderer.invoke(IpcChannel.ListBrowsers),
  openInBrowser: (id, url) => ipcRenderer.invoke(IpcChannel.OpenInBrowser, id, url),
  startDictation: (language) => ipcRenderer.invoke(IpcChannel.StartDictation, language),
  sendDictationAudio: (samples) => ipcRenderer.send(IpcChannel.DictationAudio, samples),
  onDictationText: (listener) => {
    const handler = (_event: unknown, text: string) => listener(text);
    ipcRenderer.on(IpcChannel.DictationText, handler);
    return () => ipcRenderer.off(IpcChannel.DictationText, handler);
  },
  finishDictation: () => ipcRenderer.invoke(IpcChannel.FinishDictation),
  cancelDictation: () => ipcRenderer.send(IpcChannel.CancelDictation),
  setLanguage: (language) => ipcRenderer.invoke(IpcChannel.SetLanguage, language),
  onLanguageChanged: (listener) => {
    const handler = (_event: unknown, language: Language) => listener(language);
    ipcRenderer.on(IpcChannel.LanguageChanged, handler);
    return () => ipcRenderer.off(IpcChannel.LanguageChanged, handler);
  },
  setToolPlacement: (placement) => ipcRenderer.send(IpcChannel.SetToolPlacement, placement),
  onToolPlacementChanged: (listener) => {
    const handler = (_event: unknown, placement: ToolPlacement) => listener(placement);
    ipcRenderer.on(IpcChannel.ToolPlacementChanged, handler);
    return () => ipcRenderer.off(IpcChannel.ToolPlacementChanged, handler);
  },
  onFocusSession: (listener) => {
    const handler = (_event: unknown, sessionId: string) => listener(sessionId);
    ipcRenderer.on(IpcChannel.FocusSession, handler);
    return () => ipcRenderer.off(IpcChannel.FocusSession, handler);
  },
  getAppSettings: () => ipcRenderer.invoke(IpcChannel.GetAppSettings),
  getDefaultShell: () => ipcRenderer.invoke(IpcChannel.GetDefaultShell),
  setAppSettings: (value) => ipcRenderer.invoke(IpcChannel.SetAppSettings, value),
  onAppSettingsChanged: (listener) => {
    const handler = (_event: unknown, value: AppSettings) => listener(value);
    ipcRenderer.on(IpcChannel.AppSettingsChanged, handler);
    return () => ipcRenderer.off(IpcChannel.AppSettingsChanged, handler);
  },
};

contextBridge.exposeInMainWorld('fidget', api);
