import type { EnvLevel, EnvVariablesState } from './env-variables';
import type { AutocompactWindow } from './agent/autocompact';
import type { AgentCapabilities } from './agent/capabilities';
import type {
  AgentEvent,
  InstructionFile,
  McpAction,
  PermissionMode,
  RateLimitWindow,
  RequestResponse,
  RuleChange,
} from './agent/events';
import type { DailySpend } from './agent/spend';
import type { EnvironmentState, GitIdentity, ToolId, ToolRun, ToolRunKind } from './environment';
import type { AppSettings } from './app-settings';
import type { DictationLanguage, DictationStart } from './dictation';
import type { ClaudeUpdate } from './claude-update';
import type { Transcript } from './agent/transcript';
import type {
  BinaryContent,
  ChangedFile,
  DiffHunk,
  FileContent,
  FileVersions,
  FilesChangedEvent,
  GitStatus,
  ImageContent,
  LanguageStats,
  LineChange,
  ScadRender,
  TreeEntry,
} from './files';
import type {
  CommitDetails,
  CommitSummary,
  InitDefaults,
  InitOptions,
  RepositoryState,
} from './git';
import type { Language } from './i18n';
import type { TerminalEvent, TerminalSize } from './terminal';
import type { Layout, ToolPlacement } from './layout';

export const IpcChannel = {
  GetContext: 'window:get-context',
  CloseWindow: 'window:close',
  ListRecents: 'project:list-recents',
  ListProjectFiles: 'project:list-files',
  HasProjectInstructions: 'project:has-instructions',
  GetEnvVariables: 'env:get-variables',
  SetEnvVariable: 'env:set-variable',
  ListFolder: 'files:list-folder',
  GetGitStatus: 'files:git-status',
  ReadProjectFile: 'files:read',
  GetLineChanges: 'files:line-changes',
  ReadProjectImage: 'files:read-image',
  PrepareImage: 'images:prepare',
  ReadProjectBinary: 'files:read-binary',
  RenderScad: 'files:render-scad',
  OpenInOpenscad: 'files:open-in-openscad',
  SetWatchedFiles: 'files:set-watched',
  FilesChanged: 'files:changed',
  CreateEntry: 'files:create',
  RenameEntry: 'files:rename',
  TrashEntry: 'files:trash',
  CopyEntry: 'files:copy',
  OpenWithSystem: 'files:open-with-system',
  RevealEntry: 'files:reveal',
  CopyEntryPath: 'files:copy-path',
  ListChanges: 'changes:list',
  GetPendingHunks: 'changes:hunks',
  GetFileVersions: 'changes:versions',
  RevertFile: 'changes:revert-file',
  RevertHunk: 'changes:revert-hunk',
  StageFiles: 'changes:stage',
  UnstageFiles: 'changes:unstage',
  CommitStaged: 'changes:commit',
  GenerateCommitMessage: 'changes:commit-message',
  GetRepository: 'git:repository',
  GetGitHistory: 'git:history',
  GetCommit: 'git:commit',
  GetCommitFileVersions: 'git:commit-file',
  ExplainCommit: 'git:explain-commit',
  ExplainCode: 'changes:explain',
  CopyCommitHash: 'git:copy-hash',
  CopyText: 'clipboard:copy-text',
  GetLanguageStats: 'files:language-stats',
  OpenTerminal: 'terminal:open',
  WriteTerminal: 'terminal:write',
  ResizeTerminal: 'terminal:resize',
  CloseTerminal: 'terminal:close',
  IsTerminalBusy: 'terminal:busy',
  TerminalEvent: 'terminal:event',
  MenuCommand: 'menu:command',
  GitPush: 'git:push',
  GitPull: 'git:pull',
  GitFetch: 'git:fetch',
  GetInitDefaults: 'git:init-defaults',
  InitRepository: 'git:init',
  SuggestGitignore: 'git:suggest-gitignore',
  RemoveRecent: 'project:remove-recent',
  OpenFolderDialog: 'project:open-folder-dialog',
  OpenProject: 'project:open',
  NewScratch: 'scratch:new',
  ListScratch: 'scratch:list',
  DeleteScratch: 'scratch:delete',
  KeepScratch: 'scratch:keep',
  TrustProject: 'project:trust',
  SaveLayout: 'layout:save',
  GetClaude: 'agent:get-claude',
  GetClaudeUpdate: 'agent:get-claude-update',
  ClaudeChanged: 'agent:claude-changed',
  GetEnvironment: 'env:get',
  SetGitIdentity: 'env:git-identity',
  StartToolRun: 'env:start-run',
  ToolRunChanged: 'env:run-changed',
  StopToolRun: 'env:stop-run',
  ContinueToolRun: 'env:continue-run',
  CopyToolRunCode: 'env:copy-run-code',
  AnswerToolRun: 'env:answer-run',
  OpenToolRunUrl: 'env:open-run-url',
  EnvironmentChanged: 'env:changed',
  GetAgentCapabilities: 'agent:get-capabilities',
  SendToAgent: 'agent:send',
  SetRemoteControl: 'agent:remote-control',
  InterruptAgent: 'agent:interrupt',
  SendNowToAgent: 'agent:send-now',
  ListSessions: 'agent:list-sessions',
  ListExternalSessions: 'agent:list-external-sessions',
  LoadSession: 'agent:load-session',
  RenameSession: 'agent:rename-session',
  CloseSession: 'agent:close-session',
  DeleteSession: 'agent:delete-session',
  CopyResumeCommand: 'agent:copy-resume-command',
  RespondToAgent: 'agent:respond',
  SetAgentMode: 'agent:set-mode',
  SetAgentModel: 'agent:set-model',
  GetAgentMode: 'agent:get-mode',
  GetAutocompact: 'agent:get-autocompact',
  SetAutocompact: 'agent:set-autocompact',
  ReadAgentFile: 'agent:read-file',
  WriteAgentFile: 'agent:write-file',
  DeleteMemory: 'agent:delete-memory',
  McpAction: 'agent:mcp-action',
  RevealAgentFile: 'agent:reveal-file',
  Remember: 'agent:remember',
  ChangePermissionRule: 'agent:change-permission-rule',
  ListArtifacts: 'artifacts:list',
  DeleteArtifact: 'artifacts:delete',
  HideArtifact: 'artifacts:hide',
  GetArtifactSnapshot: 'artifacts:snapshot',
  ListOtherArtifacts: 'artifacts:others',
  RefreshAccountArtifacts: 'artifacts:refresh-account',
  AddArtifact: 'artifacts:add',
  RemoveArtifact: 'artifacts:remove',
  ArtifactsChanged: 'artifacts:changed',
  OpenExternal: 'app:open-external',
  ListBrowsers: 'app:list-browsers',
  OpenInBrowser: 'app:open-in-browser',
  StartDictation: 'dictation:start',
  DictationAudio: 'dictation:audio',
  /** Main sends the words heard so far. */
  DictationText: 'dictation:text',
  FinishDictation: 'dictation:finish',
  CancelDictation: 'dictation:cancel',
  AgentEvent: 'agent:event',
  GetAgentState: 'agent:get-state',
  AgentStateChanged: 'agent:state-changed',
  SetLanguage: 'settings:set-language',
  LanguageChanged: 'settings:language-changed',
  SetToolPlacement: 'settings:set-tool-placement',
  ToolPlacementChanged: 'settings:tool-placement-changed',
  /** Main asks a project window to show a session: a notification or the tray was clicked. */
  FocusSession: 'session:focus',
  GetAppSettings: 'settings:get-app',
  SetAppSettings: 'settings:set-app',
  AppSettingsChanged: 'settings:app-changed',
  GetDefaultShell: 'settings:get-default-shell',
} as const;

/** Commands the application menu may run in a project window. */
export const menuCommands = ['terminal.new'] as const;
export type MenuCommand = (typeof menuCommands)[number];

/** An installed browser; the id means something only to main. */
export interface Browser {
  id: string;
  name: string;
}

export interface ProjectInfo {
  path: string;
  name: string;
  trusted: boolean;
  /** A quick-session folder, deleted a day after its last use (D-167). */
  scratch: boolean;
  layout: Layout | null;
  /** Where the user moved tool windows; null until the first move. */
  toolPlacement: ToolPlacement | null;
}

export type WindowContext = { language: Language } & (
  { kind: 'launcher' } | { kind: 'project'; project: ProjectInfo }
);

/** A quick-session folder in the launcher (D-167). */
export interface ScratchProject {
  path: string;
  /** The newest session's first message; null before the first one. */
  title: string | null;
  lastUsedAt: number;
  /** Null while its window is open: it is not deleted then. */
  deletesAt: number | null;
  open: boolean;
}

export interface RecentProject {
  path: string;
  name: string;
  lastOpenedAt: number;
  missing: boolean;
}

export const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
/** Claude's limit for one picture in a request. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Largest file main converts (D-166): a HEIC photo, or a PNG/JPEG over the limit. */
export const MAX_CONVERTED_IMAGE_BYTES = 50 * 1024 * 1024;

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

/** A session of this project whose CLI process runs outside Fidget IDE, usually in a terminal. */
export interface ExternalSession {
  sessionId: string;
  /** The agent is working on a turn, not waiting for input. */
  busy: boolean;
}

export interface SessionEvent {
  sessionId: string;
  event: AgentEvent;
}

/** An artifact on claude.ai that a session of this project made or changed (D-169). */
export interface ProjectArtifact {
  url: string;
  title: string;
  version?: number;
  updatedAt: number;
  /** Relative to the project, while the file is still there. */
  file?: string;
  /** The session that saved it last, when known. */
  sessionId?: string;
  /** What claude.ai calls it, such as "Docs"; absent for a plain page. */
  kind?: string;
  /** The name of the other project it was made in, when known. */
  project?: string;
}

/** Artifacts outside this project: from other projects and from the claude.ai account. */
export interface OtherArtifacts {
  artifacts: ProjectArtifact[];
  /** When the account was last asked; absent before the first time. */
  refreshedAt?: number;
}

export interface ArtifactsState {
  /** Newest first. */
  artifacts: ProjectArtifact[];
  /** Links that no longer work: cards of deleted artifacts say so. */
  deleted: string[];
  /** When the picture of each page was taken, by link; a page without a picture is absent. */
  snapshots: Record<string, number>;
}

export type AgentFileKind = 'instructions' | 'memory' | 'settings' | 'agent' | 'skill';

export interface AgentFile {
  kind: AgentFileKind;
  text: string;
  /** The path for display, with the home folder shortened to `~`. */
  displayPath: string;
}

/** Agent-wide state: limits and global instructions, kept in main between sessions. */
export interface AgentState {
  limits: RateLimitWindow[];
  /** When the CLI last reported limits, ISO time. */
  limitsUpdatedAt: string | null;
  globalInstructions: InstructionFile[];
  /** Today's estimated spending across all sessions. */
  spend: DailySpend | null;
}

export interface ClaudeChange {
  install: ClaudeInstall | null;
  update: ClaudeUpdate | null;
}

export interface ClaudeInstall {
  path: string;
  version: string | null;
}

export interface FidgetApi {
  /** Artifacts of this project, including ones found in the CLI's history on disk. */
  listArtifacts(): Promise<ArtifactsState>;
  /** Deletes it from claude.ai for good; the user has confirmed. */
  deleteArtifact(url: string): Promise<void>;
  /** Read from disk only. */
  listOtherArtifacts(): Promise<OtherArtifacts>;
  /** Asks claude.ai through a short run of the cheapest model. */
  refreshAccountArtifacts(): Promise<OtherArtifacts>;
  /** Puts one of the other artifacts on this project's list; claude.ai knows nothing of it. */
  addArtifact(url: string): Promise<void>;
  /** The way back: from this project's list to the other artifacts. */
  removeArtifact(url: string): Promise<void>;
  /** Takes it off every list here: for one that claude.ai no longer has. */
  hideArtifact(url: string): Promise<void>;
  /** The top of the page as a data URL, or null without a picture. */
  getArtifactSnapshot(url: string): Promise<string | null>;
  onArtifactsChanged(listener: (state: ArtifactsState) => void): () => void;
  getContext(): Promise<WindowContext>;
  closeWindow(): void;
  listRecents(): Promise<RecentProject[]>;
  removeRecent(path: string): Promise<void>;
  openFolderDialog(): Promise<void>;
  openProject(path: string): Promise<void>;
  /** Opens a session in a new temporary folder (D-167). */
  newScratch(): Promise<void>;
  listScratch(): Promise<ScratchProject[]>;
  deleteScratch(path: string): Promise<void>;
  /** Keeps this window's quick-session folder: off the deletion list, into recents. */
  keepScratch(): Promise<void>;
  trustProject(): Promise<void>;
  saveLayout(layout: Layout): void;
  getClaude(): Promise<ClaudeInstall | null>;
  /** The installed version against the `latest` channel; `force` checks again (D-138). */
  getClaudeUpdate(force?: boolean): Promise<ClaudeUpdate | null>;
  /** The environment section (0.4.1): tools, versions, sign-ins and what installs them. */
  getEnvironment(): Promise<EnvironmentState>;
  setGitIdentity(identity: GitIdentity): Promise<void>;
  /**
   * Installs a tool, signs in to it or updates Claude Code (D-149). Main picks the command; the
   * window has shown it first. The run goes on in a terminal for the card's details; the
   * environment is checked again when it ends.
   */
  startToolRun(tool: ToolId, kind: ToolRunKind, size: TerminalSize): Promise<ToolRun>;
  onToolRunChanged(listener: (run: ToolRun) => void): () => void;
  stopToolRun(id: string): void;
  /** Answers `gh`'s "Press Enter to open github.com", so it opens the browser. */
  continueToolRun(id: string): void;
  copyToolRunCode(id: string): void;
  /** The code a sign-in page showed, typed into the program while it waits for it. */
  answerToolRun(id: string, code: string): void;
  openToolRunUrl(id: string): Promise<void>;
  onEnvironmentChanged(listener: () => void): () => void;
  onClaudeChanged(listener: (change: ClaudeChange) => void): () => void;
  getAgentCapabilities(): Promise<AgentCapabilities>;
  listSessions(): Promise<SessionSummary[]>;
  /** Sessions of this project running outside Fidget IDE; sending to them is refused. */
  listExternalSessions(): Promise<ExternalSession[]>;
  loadSession(sessionId: string): Promise<Transcript>;
  renameSession(sessionId: string, title: string): Promise<void>;
  closeSession(sessionId: string): void;
  deleteSession(sessionId: string): Promise<void>;
  copyResumeCommand(sessionId: string): Promise<void>;
  listProjectFiles(): Promise<string[]>;
  /** Whether the project has its own CLAUDE.md (4.15). */
  hasProjectInstructions(): Promise<boolean>;
  /** The `env` blocks of Claude Code's settings and what a new session gets (0.4.3, D-158). */
  getEnvVariables(): Promise<EnvVariablesState>;
  /** Sets one variable at a level, or removes it with null. */
  setEnvVariable(level: EnvLevel, name: string, value: string | null): Promise<void>;
  /** Paths here are relative to the project folder; main refuses anything outside it. */
  listFolder(path: string): Promise<TreeEntry[]>;
  /** Null outside a git repository. */
  getGitStatus(): Promise<GitStatus | null>;
  readProjectFile(path: string): Promise<FileContent>;
  /** Lines that differ from the last commit; null outside a git repository. */
  getLineChanges(path: string): Promise<LineChange[] | null>;
  /** An image as a data URL, for the preview and for pictures in Markdown. */
  readProjectImage(path: string): Promise<ImageContent>;
  /** Converts a HEIC photo or a too-large PNG/JPEG into a picture Claude takes (D-166). */
  prepareImage(bytes: Uint8Array): Promise<ImageAttachment>;
  /** Raw bytes for PDF and 3D models. */
  readProjectBinary(path: string): Promise<BinaryContent>;
  /** Renders a `.scad` file to STL with the user's OpenSCAD. */
  renderScad(path: string): Promise<ScadRender>;
  /** Opens the file in the OpenSCAD app, to edit it there. */
  openInOpenscad(path: string): Promise<void>;
  /** Expanded folders and open files; changes in them come through `onFilesChanged`. */
  setWatchedFiles(paths: string[]): void;
  onFilesChanged(listener: (event: FilesChangedEvent) => void): () => void;
  /** Returns the new entry's path. */
  createEntry(folder: string, name: string, kind: TreeEntry['kind']): Promise<string>;
  renameEntry(path: string, name: string): Promise<string>;
  /** Moves to the system trash, so it can be restored. */
  trashEntry(path: string): Promise<void>;
  /** Pastes a copy into `folder` under a free name and returns its path. */
  copyEntry(path: string, folder: string): Promise<string>;
  openWithSystem(path: string): Promise<void>;
  revealEntry(path: string): Promise<void>;
  copyEntryPath(path: string, absolute: boolean): Promise<void>;
  /** Changed files of the project (0.2.5); null outside a git repository. */
  listChanges(): Promise<ChangedFile[] | null>;
  /** Hunks not staged yet: what still waits for review (D-113). */
  getPendingHunks(path: string): Promise<DiffHunk[] | null>;
  /** The last commit's version and the disk's, for the full diff. */
  getFileVersions(path: string): Promise<FileVersions | null>;
  /** Back to the version in the git index; a file new to git goes to the trash. */
  revertFile(path: string): Promise<void>;
  revertHunk(path: string, hunk: Pick<DiffHunk, 'header' | 'lines'>): Promise<void>;
  /** The ticks of the Changes window: into the git index and out of it (D-117). */
  stageFiles(paths: string[]): Promise<void>;
  unstageFiles(paths: string[]): Promise<void>;
  /** `git commit` of the index with this message. */
  commitStaged(message: string): Promise<void>;
  /** A commit message written by the agent, outside any session (D-117). */
  generateCommitMessage(): Promise<string>;
  /** The Git window (0.2.7): branch, remote and recent commits, or why there are none. */
  getRepository(): Promise<RepositoryState>;
  /** A page of commits from HEAD for the history tab (D-123). */
  getGitHistory(skip: number): Promise<CommitSummary[]>;
  /** A commit's tab (0.3.9): message, author, parents and files against the first parent. */
  getCommit(hash: string): Promise<CommitDetails>;
  /** A file before and after a commit; `oldPath` for a renamed one. */
  getCommitFileVersions(hash: string, path: string, oldPath?: string): Promise<FileVersions>;
  /** "What did this commit change?": a one-shot answer in Markdown, outside any session (D-142). */
  explainCommit(hash: string, language: Language): Promise<string>;
  /** "What does this code do?" on a hunk: a one-shot answer in Markdown (D-142). */
  explainCode(path: string, hunk: string, language: Language): Promise<string>;
  copyCommitHash(hash: string): Promise<void>;
  /** Agent output to the clipboard: a whole answer or one code block. */
  copyText(text: string): Promise<void>;
  /** Bytes per language for the status bar; counted in the background (0.2.8). */
  getLanguageStats(): Promise<LanguageStats>;
  /**
   * A shell in the project folder (0.3.1, D-126); returns the terminal's id. With a session
   * id, Fidget's own process of that session stops and the shell runs `claude --resume`.
   */
  openTerminal(size: TerminalSize, resumeSessionId?: string): Promise<string>;
  writeTerminal(id: string, data: string): void;
  resizeTerminal(id: string, size: TerminalSize): void;
  closeTerminal(id: string): void;
  /** Something other than the shell runs in it, so closing would stop it. */
  isTerminalBusy(id: string): Promise<boolean>;
  onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
  /** A menu item with a shortcut, such as "New terminal", asks for a command. */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
  /** Push, pull and fetch use the user's git credentials; errors carry git's own words. */
  gitPush(): Promise<void>;
  gitPull(): Promise<void>;
  gitFetch(): Promise<void>;
  getInitDefaults(): Promise<InitDefaults>;
  initRepository(options: InitOptions): Promise<void>;
  /** A starter `.gitignore` written by the agent, outside any session (D-121). */
  suggestGitignore(): Promise<string>;
  sendToAgent(
    sessionId: string,
    text: string,
    images: ImageAttachment[],
    config: SessionConfig,
  ): Promise<void>;
  respondToAgent(sessionId: string, requestId: string, response: RequestResponse): void;
  /** Also saved as the project's mode, which every new session starts with. */
  setAgentMode(sessionId: string, mode: PermissionMode): void;
  /** The mode last chosen in this project, `manual` before any choice. */
  getAgentMode(): Promise<PermissionMode>;
  setAgentModel(sessionId: string, model: string | null): void;
  /** The auto-compact window this project's sessions launch with (D-151). */
  getAutocompact(): Promise<AutocompactWindow>;
  /** Saves it for the project and relaunches the session, after its turn if one runs. */
  setAutocompact(sessionId: string | null, window: AutocompactWindow): Promise<void>;
  interruptAgent(sessionId: string): void;
  /** Into the running turn: the agent reads it after its current step. */
  sendNowToAgent(sessionId: string, messageId: string, text: string): Promise<void>;
  /** Only instruction and memory files that a session of this window reported. */
  readAgentFile(path: string): Promise<AgentFile>;
  writeAgentFile(path: string, text: string): Promise<void>;
  deleteMemory(path: string): Promise<void>;
  /** Reconnect, or disable and enable for the project through the CLI (`/mcp` does the same). */
  mcpAction(sessionId: string, server: string, action: McpAction): Promise<void>;
  /** Starts the session if needed: Remote Control works before the first message. */
  setRemoteControl(sessionId: string, enabled: boolean, config: SessionConfig): Promise<void>;
  /** Shows the file in Finder, Explorer or the file manager. */
  revealAgentFile(path: string): Promise<void>;
  remember(sessionId: string, text: string): Promise<void>;
  /** Writes the rule into the chosen settings file; the session rereads its rules. */
  changePermissionRule(sessionId: string, change: RuleChange): Promise<void>;
  openExternal(url: string): void;
  /** Browsers installed on this computer, for "Open in…" on a link. */
  listBrowsers(): Promise<Browser[]>;
  /** An http(s) link in one browser from `listBrowsers`. */
  openInBrowser(id: string, url: string): Promise<void>;
  /**
   * Starts recognizing speech in this window (D-174); an earlier dictation is dropped.
   * `denied` when the system does not let the app use the microphone.
   */
  startDictation(language: DictationLanguage): Promise<DictationStart>;
  /** Mono sound at `DICTATION_SAMPLE_RATE`, in the order it was recorded. */
  sendDictationAudio(samples: Float32Array): void;
  /** All the text heard so far, rough; `finishDictation` gives the final one (D-176). */
  onDictationText(listener: (text: string) => void): () => void;
  /** Ends the recording and gives its text; empty when nobody spoke. */
  finishDictation(): Promise<string>;
  cancelDictation(): void;
  onAgentEvent(listener: (event: SessionEvent) => void): () => void;
  /** Also lets this window open the global instruction files. */
  getAgentState(): Promise<AgentState>;
  onAgentStateChanged(listener: (state: AgentState) => void): () => void;
  setLanguage(language: Language): Promise<void>;
  onLanguageChanged(listener: (language: Language) => void): () => void;
  /** Saves where tool windows sit; other project windows follow. */
  setToolPlacement(placement: ToolPlacement): void;
  onToolPlacementChanged(listener: (placement: ToolPlacement) => void): () => void;
  onFocusSession(listener: (sessionId: string) => void): () => void;
  getAppSettings(): Promise<AppSettings>;
  /** Saves and applies at once; every window gets the new values. */
  setAppSettings(value: AppSettings): Promise<void>;
  onAppSettingsChanged(listener: (value: AppSettings) => void): () => void;
  /** The shell a terminal starts when the setting is empty, such as `/bin/zsh -l`. */
  getDefaultShell(): Promise<string>;
}
