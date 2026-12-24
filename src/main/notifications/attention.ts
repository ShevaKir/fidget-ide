import { app, BrowserWindow, Menu, Notification, Tray, type WebContents } from 'electron';
import type { TFunction } from 'i18next';
import path from 'node:path';
import type { AgentEvent } from '../../shared/agent/events';
import { createI18n, type Language } from '../../shared/i18n';
import { IpcChannel } from '../../shared/ipc';
import { settings } from '../settings';
import { allWindows, openLauncher, projectPathFor } from '../windows';
import { PendingRequests } from './pending';
import { createTrayIcon } from './tray-icon';

type Kind = 'permission' | 'finished' | 'error';

interface ShownNotification {
  title: string;
  body: string;
  silent: boolean;
  click(): void;
}

/** Tests read what would have been shown instead of getting real notifications. */
interface TestHooks {
  fidgetNotifications?: ShownNotification[];
}

const ERROR_TEXT_LENGTH = 120;

const pending = new PendingRequests();
const owners = new Map<string, WebContents>();
/** Electron drops the click handler of a notification the garbage collector took. */
const shown = new Set<Notification>();
let tray: Tray | null = null;
let t: TFunction = ((key: string) => key) as TFunction;

function recording(): boolean {
  return !app.isPackaged && process.env['FIDGET_NOTIFICATIONS'] === 'record';
}

function windowOf(contents: WebContents): BrowserWindow | null {
  return contents.isDestroyed() ? null : BrowserWindow.fromWebContents(contents);
}

/** Brings the window forward and opens the session's tab. */
function focusSession(sessionId: string): void {
  const contents = owners.get(sessionId);
  const window = contents && windowOf(contents);
  if (!contents || !window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  contents.send(IpcChannel.FocusSession, sessionId);
}

function bodyFor(kind: Kind, event: AgentEvent): string {
  if (kind === 'permission') {
    return event.type === 'permission_request'
      ? t('notification.permission', {
          tool: event.request.artifact
            ? t(`session.artifact.resolved.${event.request.artifact.action}`)
            : event.request.tool,
        })
      : t('notification.question');
  }
  if (kind === 'finished') return t('notification.finished');
  const message = event.type === 'error' || event.type === 'turn_finished' ? event.message : '';
  const line = (message ?? '').split('\n')[0]?.slice(0, ERROR_TEXT_LENGTH) ?? '';
  return line ? t('notification.errorWithText', { text: line }) : t('notification.error');
}

function notify(kind: Kind, sessionId: string, event: AgentEvent): void {
  const options = settings.getNotifications();
  if (!options[kind]) return;
  const contents = owners.get(sessionId);
  const window = contents && windowOf(contents);
  if (!contents || !window) return;
  if (options.onlyUnfocused && window.isFocused() && !window.isMinimized()) return;

  const folder = projectPathFor(contents);
  const title = folder ? path.basename(folder) : app.getName();
  const body = bodyFor(kind, event);
  const silent = !options.sound;
  const click = () => focusSession(sessionId);

  if (recording()) {
    const hooks = globalThis as TestHooks;
    hooks.fidgetNotifications ??= [];
    hooks.fidgetNotifications.push({ title, body, silent, click });
    return;
  }
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body, silent });
  shown.add(notification);
  notification.on('click', () => {
    shown.delete(notification);
    click();
  });
  notification.on('close', () => shown.delete(notification));
  notification.show();
}

function updateBadge(): void {
  const count = pending.count();
  const badge = settings.getNotifications().trayBadge ? count : 0;
  app.setBadgeCount(badge);
  if (!tray) return;
  if (process.platform === 'darwin') tray.setTitle(badge > 0 ? String(badge) : '');
  tray.setToolTip(count > 0 ? t('notification.trayWaiting', { count }) : app.getName());
}

/** The oldest request first; without one the tray just brings the app forward. */
function onTrayClick(): void {
  const sessionId = pending.oldestSession();
  if (sessionId) {
    focusSession(sessionId);
    return;
  }
  const [window] = allWindows();
  if (!window) {
    openLauncher();
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function applyTrayMenu(): void {
  // Linux trays often open only a menu, so the click has to live in it.
  if (tray && process.platform === 'linux') {
    tray.setContextMenu(
      Menu.buildFromTemplate([{ label: t('notification.trayShow'), click: onTrayClick }]),
    );
  }
}

export const attention = {
  async start(language: Language): Promise<void> {
    await this.setLanguage(language);
    tray = new Tray(createTrayIcon());
    tray.on('click', onTrayClick);
    applyTrayMenu();
    updateBadge();
  },

  async setLanguage(language: Language): Promise<void> {
    t = (await createI18n(language)).t;
    applyTrayMenu();
    updateBadge();
  },

  /** The tray badge follows its switch at once. */
  settingsChanged(): void {
    updateBadge();
  },

  sessionStarted(owner: WebContents, sessionId: string): void {
    owners.set(sessionId, owner);
  },

  onEvent(sessionId: string, event: AgentEvent): void {
    switch (event.type) {
      case 'permission_request':
        pending.add(sessionId, event.request.requestId);
        updateBadge();
        notify('permission', sessionId, event);
        return;
      case 'question_request':
        pending.add(sessionId, event.requestId);
        updateBadge();
        notify('permission', sessionId, event);
        return;
      case 'request_cancelled':
        pending.remove(sessionId, event.requestId);
        updateBadge();
        return;
      case 'turn_finished':
        pending.clearSession(sessionId);
        updateBadge();
        if (event.outcome === 'success') notify('finished', sessionId, event);
        if (event.outcome === 'error') notify('error', sessionId, event);
        return;
      case 'error':
        pending.clearSession(sessionId);
        updateBadge();
        notify('error', sessionId, event);
        return;
      default:
        return;
    }
  },

  responded(sessionId: string, requestId: string): void {
    pending.remove(sessionId, requestId);
    updateBadge();
  },

  /** The user stopped the session: nothing of it waits any more. */
  sessionClosed(sessionId: string): void {
    pending.clearSession(sessionId);
    owners.delete(sessionId);
    updateBadge();
  },
};
