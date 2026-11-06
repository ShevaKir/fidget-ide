import type { AgentEvent } from './agent/events';
import type { Language } from './i18n';
import type { Layout } from './layout';

export const IpcChannel = {
  GetContext: 'window:get-context',
  CloseWindow: 'window:close',
  ListRecents: 'project:list-recents',
  RemoveRecent: 'project:remove-recent',
  OpenFolderDialog: 'project:open-folder-dialog',
  OpenProject: 'project:open',
  TrustProject: 'project:trust',
  SaveLayout: 'layout:save',
  GetClaude: 'agent:get-claude',
  SendToAgent: 'agent:send',
  InterruptAgent: 'agent:interrupt',
  OpenExternal: 'app:open-external',
  AgentEvent: 'agent:event',
  SetLanguage: 'settings:set-language',
  LanguageChanged: 'settings:language-changed',
} as const;

export interface ProjectInfo {
  path: string;
  name: string;
  trusted: boolean;
  layout: Layout | null;
}

export type WindowContext = { language: Language } & (
  { kind: 'launcher' } | { kind: 'project'; project: ProjectInfo }
);

export interface RecentProject {
  path: string;
  name: string;
  lastOpenedAt: number;
  missing: boolean;
}

export interface ClaudeInstall {
  path: string;
  version: string | null;
}

export interface FidgetApi {
  getContext(): Promise<WindowContext>;
  closeWindow(): void;
  listRecents(): Promise<RecentProject[]>;
  removeRecent(path: string): Promise<void>;
  openFolderDialog(): Promise<void>;
  openProject(path: string): Promise<void>;
  trustProject(): Promise<void>;
  saveLayout(layout: Layout): void;
  getClaude(): Promise<ClaudeInstall | null>;
  sendToAgent(text: string): Promise<void>;
  interruptAgent(): void;
  openExternal(url: string): void;
  onAgentEvent(listener: (event: AgentEvent) => void): () => void;
  setLanguage(language: Language): Promise<void>;
  onLanguageChanged(listener: (language: Language) => void): () => void;
}
