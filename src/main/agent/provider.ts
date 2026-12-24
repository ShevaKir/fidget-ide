import type { AgentCapabilities } from '../../shared/agent/capabilities';
import type { AutocompactWindow } from '../../shared/agent/autocompact';
import type {
  AccountArtifact,
  AgentEvent,
  McpAction,
  PermissionMode,
  RequestResponse,
  RuleChange,
} from '../../shared/agent/events';
import type { ClaudeInstall, ExternalSession, ImageAttachment } from '../../shared/ipc';

export interface SessionOptions {
  cwd: string;
  /** Chosen by Fidget for new sessions, so the id is known before the process starts. */
  sessionId: string;
  resume: boolean;
  mode: PermissionMode;
  model: string | null;
  /** Read only at launch: the CLI takes no new window in a running session (D-151). */
  autocompact: AutocompactWindow;
  onEvent(event: AgentEvent): void;
  onExit(): void;
}

export interface SessionHandle {
  send(text: string, images: ImageAttachment[]): void;
  /**
   * Hands a message to the running turn: the agent reads it after its current step, or right
   * after the turn if no step is left. A `user_message` event reports when it got there.
   */
  sendNow(id: string, text: string): void;
  /** Cancels the current turn and keeps the session alive. */
  interrupt(): void;
  respond(requestId: string, response: RequestResponse): void;
  setMode(mode: PermissionMode): void;
  setModel(model: string | null): void;
  /** Needs a running session: it knows where the agent keeps memory. */
  remember(text: string): Promise<void>;
  mcpAction(server: string, action: McpAction): Promise<void>;
  /**
   * Remote Control on or off. Reports through `remote_control` events: the link first,
   * then the connection, or why it failed.
   */
  setRemoteControl(enabled: boolean): Promise<void>;
  /** Adds or removes a rule in a settings file at the user's request, then rereads the rules. */
  changePermissionRule(change: RuleChange): Promise<void>;
  /** Rereads instructions and memory after Fidget changed them. */
  refreshInspector(): void;
  stop(): void;
}

/** Everything agent-specific stays behind this interface. */
export interface AgentProvider {
  id: string;
  detect(): Promise<ClaudeInstall | null>;
  startSession(executable: string, options: SessionOptions): SessionHandle;
  capabilities(): AgentCapabilities;
  /** Processes of this agent running in `cwd` outside Fidget IDE, including its own ones. */
  listLiveSessions(cwd: string): Promise<ExternalSession[]>;
  /**
   * A short answer outside any session, on the cheapest model and without tools:
   * for small jobs such as a commit message (D-117). `input` goes to stdin.
   */
  ask(executable: string, request: OneShotRequest): Promise<string>;
  /**
   * Deletes one artifact from claude.ai for good, after the user confirmed it (D-169).
   * Resolves only when the agent reports the deletion.
   */
  deleteArtifact(executable: string, target: ArtifactTarget): Promise<void>;
  /** The user's own artifacts on claude.ai; asks a model, so only at the user's request. */
  listAccountArtifacts(executable: string): Promise<AccountArtifact[]>;
}

export interface ArtifactTarget {
  url: string;
  artifactId?: string | undefined;
  title: string;
}

export interface OneShotRequest {
  cwd: string;
  system: string;
  prompt: string;
  input: string;
}
