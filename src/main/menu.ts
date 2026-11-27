import {
  app,
  BrowserWindow,
  Menu,
  type BaseWindow,
  type MenuItemConstructorOptions,
} from 'electron';
import { createI18n, type Language } from '../shared/i18n';
import { IpcChannel, type MenuCommand } from '../shared/ipc';
import { pickAndOpenProject, projectPathFor } from './windows';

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
}
