import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';
import { createI18n, type Language } from '../shared/i18n';
import { pickAndOpenProject } from './windows';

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
