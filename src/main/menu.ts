import {
  app,
  BrowserWindow,
  Menu,
  type BaseWindow,
  type MenuItemConstructorOptions,
} from 'electron';
import { createI18n, type Language } from '../shared/i18n';
import { IpcChannel, type MenuCommand } from '../shared/ipc';
import { newScratch } from './projects/scratch';
import { NEW_WINDOW_ARGUMENT, openLauncher, pickAndOpenProject, projectPathFor } from './windows';

/** Project windows only: the launcher has no terminal to open. */
function runInWindow(window: BaseWindow | undefined, command: MenuCommand): void {
  if (window instanceof BrowserWindow && projectPathFor(window.webContents)) {
    window.webContents.send(IpcChannel.MenuCommand, command);
  }
}

export async function applyMenu(language: Language): Promise<void> {
  const { t } = await createI18n(language);
  const isMac = process.platform === 'darwin';

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: t('menu.file'),
      submenu: [
        {
          label: t('menu.newWindow'),
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => openLauncher(),
        },
        {
          label: t('menu.newScratch'),
          accelerator: 'CmdOrCtrl+Alt+N',
          click: () => void newScratch(),
        },
        {
          label: t('menu.openFolder'),
          accelerator: 'CmdOrCtrl+O',
          click: () => void pickAndOpenProject(BrowserWindow.getFocusedWindow()),
        },
        {
          id: 'new-terminal',
          label: t('menu.newTerminal'),
          // As in VS Code; the menu catches it even while the terminal frame has focus.
          accelerator: 'Ctrl+`',
          click: (_item, window) => runInWindow(window, 'terminal.new'),
        },
        { type: 'separator' },
        { role: 'close', label: t('menu.closeWindow') },
        ...(isMac ? [] : [{ role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    ...(app.isPackaged ? [] : [{ role: 'viewMenu' } as const]),
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  applyIconMenu(t('menu.newWindow'), t('menu.newScratch'));
}

/**
 * "New Window" on the app icon: the Dock menu on macOS, the taskbar jump list on Windows.
 * The app keeps one process, so the new window is a launcher in it, not a second copy.
 */
function applyIconMenu(newWindow: string, newScratchLabel: string): void {
  if (process.platform === 'darwin') {
    app.dock?.setMenu(
      Menu.buildFromTemplate([
        { label: newWindow, click: () => openLauncher() },
        { label: newScratchLabel, click: () => void newScratch() },
      ]),
    );
  } else if (process.platform === 'win32' && app.isPackaged) {
    // The task starts the app again; the running one gets the argument in "second-instance".
    app.setUserTasks([
      {
        program: process.execPath,
        arguments: NEW_WINDOW_ARGUMENT,
        iconPath: process.execPath,
        iconIndex: 0,
        title: newWindow,
        description: newWindow,
      },
    ]);
  }
}
