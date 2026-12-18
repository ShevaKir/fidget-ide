import { app, BrowserWindow } from 'electron';
import log from 'electron-log/main';
import { stopAllSessions } from './agent/sessions';
import { loadShellEnv } from './env/load-shell-env';
import { currentLanguage, registerIpc } from './ipc';
import { applyMenu } from './menu';
import { startScratchSweep } from './projects/scratch';
import { attention } from './notifications/attention';
import { allWindows, hardenDefaultSession, NEW_WINDOW_ARGUMENT, openLauncher } from './windows';

log.initialize();

async function start(): Promise<void> {
  await loadShellEnv();
  await app.whenReady();

  hardenDefaultSession();
  registerIpc();
  await applyMenu(currentLanguage());
  await attention.start(currentLanguage());
  openLauncher();
  startScratchSweep();

  app.on('before-quit', stopAllSessions);
  app.on('activate', () => {
    if (allWindows().length === 0) openLauncher();
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(NEW_WINDOW_ARGUMENT)) {
      openLauncher();
      return;
    }
    const [window] = BrowserWindow.getAllWindows();
    if (window) window.focus();
    else openLauncher();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  start().catch((error: unknown) => {
    log.error('Startup failed:', error);
    app.exit(1);
  });
} else {
  app.quit();
}
