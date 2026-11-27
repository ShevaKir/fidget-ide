import Store from 'electron-store';
import type { Language } from '../shared/i18n';
import type { AgentState } from '../shared/ipc';
import { parseNotificationSettings, type NotificationSettings } from '../shared/notifications';
import { parseToolPlacement, type Layout, type ToolPlacement } from '../shared/layout';
import type { RecentEntry } from './projects/recents';

interface ProjectRecord {
  trusted?: boolean;
  layout?: Layout;
  titles?: Record<string, string>;
}

interface Settings {
  language?: Language;
  recents: RecentEntry[];
  projects: Record<string, ProjectRecord>;
  agent?: AgentState;
  /** One for the whole app: windows stay where the user put them in every project. */
  toolPlacement?: ToolPlacement;
  notifications?: NotificationSettings;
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
  setNotifications: (value: NotificationSettings) => store.set('notifications', value),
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
  getProject: (path: string): ProjectRecord => store.get('projects')[path] ?? {},
  trustProject: (path: string) => updateProject(path, { trusted: true }),
  saveLayout: (path: string, layout: Layout) => updateProject(path, { layout }),
  renameSession: (path: string, sessionId: string, title: string) => {
    const titles = store.get('projects')[path]?.titles;
    updateProject(path, { titles: { ...titles, [sessionId]: title } });
  },
};
