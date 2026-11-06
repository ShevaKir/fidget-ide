import Store from 'electron-store';
import type { Language } from '../shared/i18n';
import type { Layout } from '../shared/layout';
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
  getRecents: () => store.get('recents'),
  setRecents: (recents: RecentEntry[]) => store.set('recents', recents),
  getProject: (path: string): ProjectRecord => store.get('projects')[path] ?? {},
  trustProject: (path: string) => updateProject(path, { trusted: true }),
  saveLayout: (path: string, layout: Layout) => updateProject(path, { layout }),
  renameSession: (path: string, sessionId: string, title: string) => {
    const titles = store.get('projects')[path]?.titles;
    updateProject(path, { titles: { ...titles, [sessionId]: title } });
  },
};
