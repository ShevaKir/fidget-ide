import { app } from 'electron';
import Store from 'electron-store';
import { z } from 'zod';
import { permissionModes, type PermissionMode } from '../shared/agent/events';
import { autocompactWindowSchema, type AutocompactWindow } from '../shared/agent/autocompact';
import {
  appSettingsSchema,
  defaultAppSettings,
  parseOr,
  type AppSettings,
} from '../shared/app-settings';
import { resolveLanguage, type Language } from '../shared/i18n';
import type { AgentState } from '../shared/ipc';
import { parseNotificationSettings, type NotificationSettings } from '../shared/notifications';
import { parseToolPlacement, type Layout, type ToolPlacement } from '../shared/layout';
import { parseAccountList, type AccountList } from './artifacts/others';
import { parseArtifacts, parseDeletedArtifacts, type ArtifactRecord } from './artifacts/records';
import type { RecentEntry } from './projects/recents';
import { parseScratch, type ScratchRecords } from './projects/scratch-records';

interface ProjectRecord {
  trusted?: boolean;
  layout?: Layout;
  titles?: Record<string, string>;
  /** Parsed on read: an older or broken value falls back to `auto`. */
  autocompact?: unknown;
  /** The permission mode last chosen in this project; parsed on read. */
  mode?: unknown;
  /** Artifacts made in this project (D-169); parsed on read. */
  artifacts?: unknown;
}

interface Settings {
  language?: Language;
  recents: RecentEntry[];
  projects: Record<string, ProjectRecord>;
  agent?: AgentState;
  /** One for the whole app: windows stay where the user put them in every project. */
  toolPlacement?: ToolPlacement;
  notifications?: NotificationSettings;
  zoom?: unknown;
  hintDelay?: unknown;
  scrollbarSize?: unknown;
  terminalFontSize?: unknown;
  terminalShell?: unknown;
  dictationLanguage?: unknown;
  setupDismissed?: unknown;
  /** Quick-session folders waiting for deletion (D-167); parsed on read. */
  scratch?: unknown;
  /** Links of deleted artifacts; parsed on read. */
  deletedArtifacts?: unknown;
  /** The last list of the account's artifacts; parsed on read. */
  accountArtifacts?: unknown;
}

// Project keys are file paths, which may contain dots.
const store = new Store<Settings>({
  accessPropertiesByDotNotation: false,
  defaults: { recents: [], projects: {} },
});

function updateProject(path: string, update: ProjectRecord): void {
  const projects = store.get('projects');
  store.set('projects', { ...projects, [path]: { ...projects[path], ...update } });
}

export const settings = {
  getLanguage: () => store.get('language'),
  setLanguage: (language: Language) => store.set('language', language),
  getToolPlacement: (): ToolPlacement | null => parseToolPlacement(store.get('toolPlacement')),
  setToolPlacement: (placement: ToolPlacement) => store.set('toolPlacement', placement),
  getNotifications: (): NotificationSettings =>
    parseNotificationSettings(store.get('notifications')),
  /** Each value falls back to its default on its own, so one broken field resets only itself. */
  getAppSettings: (): AppSettings => {
    const shape = appSettingsSchema.shape;
    return {
      zoom: parseOr(shape.zoom, store.get('zoom'), defaultAppSettings.zoom),
      hintDelay: parseOr(shape.hintDelay, store.get('hintDelay'), defaultAppSettings.hintDelay),
      scrollbarSize: parseOr(
        shape.scrollbarSize,
        store.get('scrollbarSize'),
        defaultAppSettings.scrollbarSize,
      ),
      notifications: parseNotificationSettings(store.get('notifications')),
      terminalFontSize: parseOr(
        shape.terminalFontSize,
        store.get('terminalFontSize'),
        defaultAppSettings.terminalFontSize,
      ),
      terminalShell: parseOr(
        shape.terminalShell,
        store.get('terminalShell'),
        defaultAppSettings.terminalShell,
      ),
      // Until the user chooses, people are expected to speak the language they read.
      dictationLanguage: parseOr(
        shape.dictationLanguage,
        store.get('dictationLanguage'),
        store.get('language') ?? resolveLanguage(app.getLocale()),
      ),
      setupDismissed: parseOr(
        shape.setupDismissed,
        store.get('setupDismissed'),
        defaultAppSettings.setupDismissed,
      ),
    };
  },
  setAppSettings: (value: AppSettings) => {
    store.set('zoom', value.zoom);
    store.set('hintDelay', value.hintDelay);
    store.set('scrollbarSize', value.scrollbarSize);
    store.set('notifications', value.notifications);
    store.set('terminalFontSize', value.terminalFontSize);
    store.set('terminalShell', value.terminalShell);
    store.set('dictationLanguage', value.dictationLanguage);
    store.set('setupDismissed', value.setupDismissed);
  },
  getRecents: () => store.get('recents'),
  setRecents: (recents: RecentEntry[]) => store.set('recents', recents),
  getAgentState: (): AgentState | undefined => {
    const saved = store.get('agent');
    // Written by an older version without some fields: start over.
    return saved && Array.isArray(saved.limits) && Array.isArray(saved.globalInstructions)
      ? { ...saved, spend: saved.spend ?? null }
      : undefined;
  },
  saveAgentState: (state: AgentState) => store.set('agent', state),
  getScratch: (): ScratchRecords => parseScratch(store.get('scratch')),
  setScratch: (records: ScratchRecords) => store.set('scratch', records),
  getArtifacts: (path: string): ArtifactRecord[] =>
    parseArtifacts(store.get('projects')[path]?.artifacts),
  setArtifacts: (path: string, artifacts: ArtifactRecord[]) => updateProject(path, { artifacts }),
  /** Projects with artifacts of their own: one page can belong to several. */
  getArtifactProjects: (): string[] =>
    Object.entries(store.get('projects')).flatMap(([path, project]) =>
      project.artifacts ? [path] : [],
    ),
  getDeletedArtifacts: (): string[] => parseDeletedArtifacts(store.get('deletedArtifacts')),
  getAccountArtifacts: (): AccountList | null => parseAccountList(store.get('accountArtifacts')),
  setAccountArtifacts: (list: AccountList) => store.set('accountArtifacts', list),
  setDeletedArtifacts: (urls: string[]) => store.set('deletedArtifacts', urls),
  forgetProject: (path: string) => {
    const projects = Object.entries(store.get('projects')).filter(([key]) => key !== path);
    store.set('projects', Object.fromEntries(projects));
  },
  getProject: (path: string): ProjectRecord => store.get('projects')[path] ?? {},
  trustProject: (path: string) => updateProject(path, { trusted: true }),
  saveLayout: (path: string, layout: Layout) => updateProject(path, { layout }),
  getAutocompact: (path: string): AutocompactWindow =>
    parseOr(autocompactWindowSchema, store.get('projects')[path]?.autocompact, 'auto'),
  setAutocompact: (path: string, autocompact: AutocompactWindow) =>
    updateProject(path, { autocompact }),
  getMode: (path: string): PermissionMode =>
    parseOr(z.enum(permissionModes), store.get('projects')[path]?.mode, 'manual'),
  setMode: (path: string, mode: PermissionMode) => updateProject(path, { mode }),
  renameSession: (path: string, sessionId: string, title: string) => {
    const titles = store.get('projects')[path]?.titles;
    updateProject(path, { titles: { ...titles, [sessionId]: title } });
  },
};
