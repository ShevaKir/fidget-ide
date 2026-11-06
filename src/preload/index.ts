import { contextBridge, ipcRenderer } from 'electron';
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
  setLanguage: (language) => ipcRenderer.invoke(IpcChannel.SetLanguage, language),
  onLanguageChanged: (listener) => {
    const handler = (_event: unknown, language: Language) => listener(language);
    ipcRenderer.on(IpcChannel.LanguageChanged, handler);
    return () => ipcRenderer.off(IpcChannel.LanguageChanged, handler);
  },
};

contextBridge.exposeInMainWorld('fidget', api);
