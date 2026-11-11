import type { AgentCapabilities } from './agent/capabilities';
import type { AgentEvent, PermissionMode, RequestResponse } from './agent/events';
import type { Transcript } from './agent/transcript';
import type { Language } from './i18n';
import type { Layout } from './layout';

export const IpcChannel = {
  GetContext: 'window:get-context',
  CloseWindow: 'window:close',
  ListRecents: 'project:list-recents',
  ListProjectFiles: 'project:list-files',
  RemoveRecent: 'project:remove-recent',
  OpenFolderDialog: 'project:open-folder-dialog',
  OpenProject: 'project:open',
  TrustProject: 'project:trust',
  SaveLayout: 'layout:save',
  GetClaude: 'agent:get-claude',
  GetAgentCapabilities: 'agent:get-capabilities',
  SendToAgent: 'agent:send',
  InterruptAgent: 'agent:interrupt',
  ListSessions: 'agent:list-sessions',
  LoadSession: 'agent:load-session',
  RenameSession: 'agent:rename-session',
  CloseSession: 'agent:close-session',
  DeleteSession: 'agent:delete-session',
  CopyResumeCommand: 'agent:copy-resume-command',
  RespondToAgent: 'agent:respond',
  SetAgentMode: 'agent:set-mode',
  SetAgentModel: 'agent:set-model',
  DeleteMemory: 'agent:delete-memory',
  UpdateMemory: 'agent:update-memory',
  Remember: 'agent:remember',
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

export const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

export interface ImageAttachment {
  mediaType: (typeof imageTypes)[number];
  /** Base64 without the data URL prefix. */
  data: string;
}

export interface SessionConfig {
  mode: PermissionMode;
  /** Null keeps the model from the user's Claude Code settings. */
  model: string | null;
  /** Continues an existing conversation instead of starting one. */
  resume: boolean;
}

export interface SessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  costUsd?: number;
}

export interface SessionEvent {
  sessionId: string;
  event: AgentEvent;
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
  getAgentCapabilities(): Promise<AgentCapabilities>;
  listSessions(): Promise<SessionSummary[]>;
  loadSession(sessionId: string): Promise<Transcript>;
  renameSession(sessionId: string, title: string): Promise<void>;
  closeSession(sessionId: string): void;
  deleteSession(sessionId: string): Promise<void>;
  copyResumeCommand(sessionId: string): Promise<void>;
  listProjectFiles(): Promise<string[]>;
  sendToAgent(
    sessionId: string,
    text: string,
    images: ImageAttachment[],
    config: SessionConfig,
  ): Promise<void>;
  respondToAgent(sessionId: string, requestId: string, response: RequestResponse): void;
  setAgentMode(sessionId: string, mode: PermissionMode): void;
  setAgentModel(sessionId: string, model: string | null): void;
  interruptAgent(sessionId: string): void;
  deleteMemory(sessionId: string, entryId: string): Promise<void>;
  updateMemory(sessionId: string, entryId: string, body: string): Promise<void>;
  remember(sessionId: string, text: string): Promise<void>;
  openExternal(url: string): void;
  onAgentEvent(listener: (event: SessionEvent) => void): () => void;
  setLanguage(language: Language): Promise<void>;
  onLanguageChanged(listener: (language: Language) => void): () => void;
}
