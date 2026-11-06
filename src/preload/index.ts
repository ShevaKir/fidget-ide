import { contextBridge, ipcRenderer } from 'electron';
import { IpcChannel, type FidgetApi } from '../shared/ipc';

const api: FidgetApi = {
  getDiagnostics: () => ipcRenderer.invoke(IpcChannel.GetDiagnostics),
};

contextBridge.exposeInMainWorld('fidget', api);
