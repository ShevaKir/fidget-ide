import { contextBridge, ipcRenderer } from 'electron';
import type { AgentEvent } from '../shared/agent/events';
import type { Language } from '../shared/i18n';
import { IpcChannel, type FidgetApi } from '../shared/ipc';

const api: FidgetApi = {
  getContext: () => ipcRenderer.invoke(IpcChannel.GetContext),
  closeWindow: () => ipcRenderer.send(IpcChannel.CloseWindow),
  listRecents: () => ipcRenderer.invoke(IpcChannel.ListRecents),
  removeRecent: (path) => ipcRenderer.invoke(IpcChannel.RemoveRecent, path),
  openFolderDialog: () => ipcRenderer.invoke(IpcChannel.OpenFolderDialog),
  openProject: (path) => ipcRenderer.invoke(IpcChannel.OpenProject, path),
  trustProject: () => ipcRenderer.invoke(IpcChannel.TrustProject),
  saveLayout: (layout) => ipcRenderer.send(IpcChannel.SaveLayout, layout),
  getClaude: () => ipcRenderer.invoke(IpcChannel.GetClaude),
  sendToAgent: (text, config) => ipcRenderer.invoke(IpcChannel.SendToAgent, text, config),
  respondToAgent: (requestId, response) =>
    ipcRenderer.send(IpcChannel.RespondToAgent, requestId, response),
  setAgentMode: (mode) => ipcRenderer.send(IpcChannel.SetAgentMode, mode),
  setAgentModel: (model) => ipcRenderer.send(IpcChannel.SetAgentModel, model),
  interruptAgent: () => ipcRenderer.send(IpcChannel.InterruptAgent),
  openExternal: (url) => ipcRenderer.send(IpcChannel.OpenExternal, url),
  onAgentEvent: (listener) => {
    const handler = (_event: unknown, agentEvent: AgentEvent) => listener(agentEvent);
    ipcRenderer.on(IpcChannel.AgentEvent, handler);
    return () => ipcRenderer.off(IpcChannel.AgentEvent, handler);
  },
  setLanguage: (language) => ipcRenderer.invoke(IpcChannel.SetLanguage, language),
  onLanguageChanged: (listener) => {
    const handler = (_event: unknown, language: Language) => listener(language);
    ipcRenderer.on(IpcChannel.LanguageChanged, handler);
    return () => ipcRenderer.off(IpcChannel.LanguageChanged, handler);
  },
};

contextBridge.exposeInMainWorld('fidget', api);
