import { app, BrowserWindow, ipcMain } from 'electron';
import log from 'electron-log/main';
import { IpcChannel, type Diagnostics } from '../shared/ipc';
import { findExecutable } from './env/find-executable';
import { loadShellEnv } from './env/load-shell-env';
import { createMainWindow, hardenDefaultSession } from './window';

log.initialize();

function getDiagnostics(): Diagnostics {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    platform: process.platform,
    claudePath: findExecutable('claude', {
      pathValue: process.env['PATH'],
      platform: process.platform,
      pathExt: process.env['PATHEXT'],
    }),
  };
}

async function start(): Promise<void> {
  await loadShellEnv();
  await app.whenReady();

  hardenDefaultSession();
  ipcMain.handle(IpcChannel.GetDiagnostics, getDiagnostics);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

start().catch((error: unknown) => {
  log.error('Startup failed:', error);
  app.exit(1);
});
