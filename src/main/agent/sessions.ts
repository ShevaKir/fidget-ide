import { app, shell, type WebContents } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AgentEvent,
  McpAction,
  PermissionMode,
  RequestResponse,
  RuleChange,
} from '../../shared/agent/events';
import {
  IpcChannel,
  type AgentFile,
  type AgentFileKind,
  type ExternalSession,
  type ImageAttachment,
  type SessionConfig,
  type SessionSummary,
} from '../../shared/ipc';
import { SessionCosts } from '../../shared/agent/spend';
import { noteArtifactEvent } from '../artifacts/artifacts';
import { shortenHome } from '../env/shorten-home';
import { attention } from '../notifications/attention';
import { settings } from '../settings';
import { agentState } from './agent-state';
import { findProjectFolder, listSessions, loadTranscript } from './claude/history';
import { deleteMemory } from './claude/memory';
import { claudeProvider } from './claude/provider';
import type { SessionHandle } from './provider';
import type { AutocompactWindow } from '../../shared/agent/autocompact';

interface RunningSession {
  owner: WebContents;
  handle: SessionHandle;
  cwd: string;
  /** Kept up to date, so a restart launches with the current mode and model. */
  config: SessionConfig;
  /** Between a message and the end of its turn. */
  busy: boolean;
  /** A new auto-compact window waits for the turn to end (D-151). */
  restartWhenIdle: boolean;
}

const running = new Map<string, RunningSession>();
/** Processes still starting for their first message; a message sent now waits for them. */
const starting = new Map<string, Promise<SessionHandle>>();
/**
 * Files a window may open in the editor: only those its sessions reported.
 * The renderer names a path, so anything else is refused.
 */
const editable = new WeakMap<WebContents, Map<string, AgentFileKind>>();

function rememberEditable(contents: WebContents, event: AgentEvent): void {
  const files = editable.get(contents) ?? new Map<string, AgentFileKind>();
  editable.set(contents, files);
  if (event.type === 'instructions_changed') {
    for (const file of event.files) files.set(file.path, 'instructions');
  } else if (event.type === 'memory_changed') {
    for (const entry of event.entries) files.set(entry.path, 'memory');
  } else if (event.type === 'memory_saved') {
    files.set(event.entry.path, 'memory');
  } else if (event.type === 'permission_rules') {
    for (const rule of event.rules) if (rule.file) files.set(rule.file, 'settings');
  } else if (event.type === 'skills_changed') {
    for (const skill of event.skills) if (skill.file) files.set(skill.file, 'skill');
  } else if (event.type === 'hooks_changed') {
    for (const hook of event.hooks) if (hook.file) files.set(hook.file, 'settings');
  } else if (event.type === 'agents_changed') {
    for (const agent of event.agents) if (agent.file) files.set(agent.file, 'agent');
  } else if (event.type === 'agent_settings') {
    for (const error of event.errors) if (error.file) files.set(error.file, 'settings');
  }
}

function editableKind(contents: WebContents, file: string): AgentFileKind {
  const kind =
    editable.get(contents)?.get(file) ??
    (agentState.isGlobalInstruction(file) ? 'instructions' : undefined);
  if (!kind) throw new Error('This file was not reported by a session');
  return kind;
}
/** A session whose process ended is resumed rather than created again. */
const started = new Set<string>();
/**
 * Sessions the user put on Remote Control. The link ends with the process, so a new
 * process for the same session, such as after a restart, turns it on again.
 */
const remoteWanted = new Set<string>();
const costs = new SessionCosts();

/** A resumed session reports its old total too; that was spent on another day or already counted. */
function historyCost(cwd: string, sessionId: string): number {
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) return 0;
  return listSessions(folder).find((session) => session.id === sessionId)?.costUsd ?? 0;
}

export function historyRoot(): string | undefined {
  return app.isPackaged ? undefined : process.env['FIDGET_CLAUDE_PROJECTS'];
}

async function startSession(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  config: SessionConfig,
): Promise<SessionHandle> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');

  const resume = config.resume || started.has(sessionId);
  costs.start(sessionId, resume ? historyCost(cwd, sessionId) : 0);
  attention.sessionStarted(contents, sessionId);
  const handle: SessionHandle = claudeProvider.startSession(install.path, {
    cwd,
    sessionId,
    resume,
    mode: config.mode,
    model: config.model,
    autocompact: settings.getAutocompact(cwd),
    onEvent: (event) => {
      if (event.type === 'rate_limits') {
        agentState.updateLimits(event.windows);
        return;
      }
      if (event.type === 'instructions_changed') agentState.updateInstructions(event.files);
      if (event.type === 'session_cost') {
        agentState.addSpend(costs.report(sessionId, event.costUsd));
      }
      noteArtifactEvent(cwd, sessionId, event);
      attention.onEvent(sessionId, event);
      rememberEditable(contents, event);
      if (!contents.isDestroyed()) {
        contents.send(IpcChannel.AgentEvent, { sessionId, event });
      }
      if (event.type === 'turn_finished') turnFinished(sessionId);
    },
    // After a restart the old process ends late; it must not drop the new one.
    onExit: () => {
      if (running.get(sessionId)?.handle !== handle) return;
      running.delete(sessionId);
      if (remoteWanted.has(sessionId) && !contents.isDestroyed()) {
        const event: AgentEvent = { type: 'remote_control', remote: { status: 'off' } };
        contents.send(IpcChannel.AgentEvent, { sessionId, event });
      }
    },
  });
  started.add(sessionId);
  if (remoteWanted.has(sessionId)) void handle.setRemoteControl(true);
  running.set(sessionId, {
    owner: contents,
    handle,
    cwd,
    config,
    busy: false,
    restartWhenIdle: false,
  });
  return handle;
}

/**
 * Marks the process as starting, so a message never starts a second one for the same
 * session. Not async: the caller awaits this very promise before a `sendNow` waiting on
 * it, which keeps the first message ahead.
 */
function launch(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  config: SessionConfig,
): Promise<SessionHandle> {
  const start = startSession(contents, cwd, sessionId, config);
  starting.set(sessionId, start);
  start.then(
    () => starting.delete(sessionId),
    () => starting.delete(sessionId),
  );
  return start;
}

function turnFinished(sessionId: string): void {
  const session = running.get(sessionId);
  if (!session) return;
  session.busy = false;
  if (session.restartWhenIdle) restart(sessionId);
}

/** The same conversation in a new process, which reads the launch settings again. */
function restart(sessionId: string): void {
  const session = running.get(sessionId);
  if (!session) return;
  session.handle.stop();
  running.delete(sessionId);
  launch(session.owner, session.cwd, sessionId, { ...session.config, resume: true }).catch(
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (!session.owner.isDestroyed()) {
        session.owner.send(IpcChannel.AgentEvent, {
          sessionId,
          event: { type: 'error', message },
        });
      }
    },
  );
}

/**
 * Saves the project's window for new sessions and relaunches this one, now or after its
 * turn: the CLI reads the window only at launch (D-151).
 */
export async function setAutocompact(
  contents: WebContents,
  cwd: string,
  sessionId: string | null,
  window: AutocompactWindow,
): Promise<void> {
  settings.setAutocompact(cwd, window);
  if (!sessionId) return;
  await starting.get(sessionId)?.catch(() => undefined);
  const session = running.get(sessionId);
  if (!session || session.owner !== contents) return;
  if (session.busy) session.restartWhenIdle = true;
  else restart(sessionId);
}

/** Sessions belong to one window; another window must not reach them. */
function owned(contents: WebContents, sessionId: string): SessionHandle | undefined {
  const session = running.get(sessionId);
  return session?.owner === contents ? session.handle : undefined;
}

export async function sendToSession(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  text: string,
  images: ImageAttachment[],
  config: SessionConfig,
): Promise<void> {
  if (running.has(sessionId) && !owned(contents, sessionId)) {
    throw new Error('This session belongs to another window');
  }
  // Two processes writing one history corrupt it.
  if (!running.has(sessionId) && (await isExternal(cwd, sessionId))) {
    throw new Error('This session is running outside Fidget IDE');
  }
  await starting.get(sessionId)?.catch(() => undefined);
  const handle = owned(contents, sessionId) ?? (await launch(contents, cwd, sessionId, config));
  const session = running.get(sessionId);
  if (session) session.busy = true;
  handle.send(text, images);
}

/** Only into a running turn: its process is up or still starting for the turn's message. */
export async function sendNowToSession(
  contents: WebContents,
  sessionId: string,
  messageId: string,
  text: string,
): Promise<void> {
  await starting.get(sessionId);
  const handle = owned(contents, sessionId);
  if (!handle) throw new Error('The session is not running');
  handle.sendNow(messageId, text);
}

export function interruptSession(contents: WebContents, sessionId: string): void {
  owned(contents, sessionId)?.interrupt();
}

export function respondToRequest(
  contents: WebContents,
  sessionId: string,
  requestId: string,
  response: RequestResponse,
): void {
  const handle = owned(contents, sessionId);
  if (!handle) return;
  handle.respond(requestId, response);
  attention.responded(sessionId, requestId);
}

/** Before the first message there is no process yet; the choice goes in with that message. */
export function setSessionMode(
  contents: WebContents,
  sessionId: string,
  mode: PermissionMode,
): void {
  owned(contents, sessionId)?.setMode(mode);
  const session = running.get(sessionId);
  if (session?.owner === contents) session.config = { ...session.config, mode };
}

export function setSessionModel(
  contents: WebContents,
  sessionId: string,
  model: string | null,
): void {
  owned(contents, sessionId)?.setModel(model);
  const session = running.get(sessionId);
  if (session?.owner === contents) session.config = { ...session.config, model };
}

function requireOwned(contents: WebContents, sessionId: string): SessionHandle {
  const handle = owned(contents, sessionId);
  if (!handle) throw new Error('The session is not running');
  return handle;
}

/** Instruction sizes and the memory list change with the files. */
function refreshInspectorsOf(contents: WebContents): void {
  for (const session of running.values()) {
    if (session.owner === contents) session.handle.refreshInspector();
  }
}

export async function readAgentFile(contents: WebContents, file: string): Promise<AgentFile> {
  const kind = editableKind(contents, file);
  // A deleted file opens empty and is created again on save.
  const text = existsSync(file) ? await readFile(file, 'utf8') : '';
  return { kind, text, displayPath: shortenHome(file, app.getPath('home')) };
}

export function revealAgentFile(contents: WebContents, file: string): void {
  editableKind(contents, file);
  shell.showItemInFolder(file);
}

function assertJsonObject(text: string): void {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`Not valid JSON: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Not valid JSON: the settings must be an object');
  }
}

export async function writeAgentFile(
  contents: WebContents,
  file: string,
  text: string,
): Promise<void> {
  // A broken settings file makes the CLI drop all of it without a word (D-012).
  if (editableKind(contents, file) === 'settings') assertJsonObject(text);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  refreshInspectorsOf(contents);
}

export async function deleteMemoryFile(contents: WebContents, file: string): Promise<void> {
  if (editableKind(contents, file) !== 'memory') throw new Error('Not a memory entry');
  await deleteMemory(path.dirname(file), path.basename(file));
  editable.get(contents)?.delete(file);
  refreshInspectorsOf(contents);
}

/**
 * Turns Remote Control on or off. A session that has not started yet starts its process
 * now, so it can be driven from the phone before the first message here.
 */
export async function setRemoteControl(
  contents: WebContents,
  cwd: string,
  sessionId: string,
  enabled: boolean,
  config: SessionConfig,
): Promise<void> {
  if (!enabled) {
    remoteWanted.delete(sessionId);
    await owned(contents, sessionId)?.setRemoteControl(false);
    return;
  }
  if (running.has(sessionId) && !owned(contents, sessionId)) {
    throw new Error('This session belongs to another window');
  }
  if (!running.has(sessionId) && (await isExternal(cwd, sessionId))) {
    throw new Error('This session is running outside Fidget IDE');
  }
  await starting.get(sessionId)?.catch(() => undefined);
  remoteWanted.add(sessionId);
  const handle = owned(contents, sessionId);
  // A new process turns it on by itself, see startSession.
  if (handle) await handle.setRemoteControl(true);
  else await launch(contents, cwd, sessionId, config);
}

export function mcpAction(
  contents: WebContents,
  sessionId: string,
  server: string,
  action: McpAction,
): Promise<void> {
  return requireOwned(contents, sessionId).mcpAction(server, action);
}

export function changePermissionRule(
  contents: WebContents,
  sessionId: string,
  change: RuleChange,
): Promise<void> {
  return requireOwned(contents, sessionId).changePermissionRule(change);
}

export function remember(contents: WebContents, sessionId: string, text: string) {
  return requireOwned(contents, sessionId).remember(text);
}

export function closeSession(contents: WebContents, sessionId: string): void {
  remoteWanted.delete(sessionId);
  const handle = owned(contents, sessionId);
  handle?.stop();
  running.delete(sessionId);
  if (handle) attention.sessionClosed(sessionId);
}

/** Removes a session from Claude Code's own history, so `claude --resume` loses it too. */
export async function deleteSession(cwd: string, sessionId: string): Promise<void> {
  if (running.has(sessionId)) throw new Error('Stop the session before deleting it');
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) return;
  await rm(path.join(folder, `${sessionId}.jsonl`), { force: true });
  await rm(path.join(folder, sessionId), { recursive: true, force: true });
}

export function stopSessionsOf(contents: WebContents): void {
  for (const [id, session] of running) {
    if (session.owner === contents) {
      session.handle.stop();
      running.delete(id);
      attention.sessionClosed(id);
    }
  }
}

export function runningSessionCount(): number {
  return running.size;
}

export function stopAllSessions(): void {
  for (const [id, session] of running) {
    session.handle.stop();
    running.delete(id);
  }
}

/** Live CLI processes in the folder, minus the ones Fidget IDE started itself. */
export async function externalSessions(cwd: string): Promise<ExternalSession[]> {
  const live = await claudeProvider.listLiveSessions(cwd);
  return live.filter((session) => !running.has(session.sessionId));
}

async function isExternal(cwd: string, sessionId: string): Promise<boolean> {
  return (await externalSessions(cwd)).some((session) => session.sessionId === sessionId);
}

export function sessionHistory(cwd: string): SessionSummary[] {
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) return [];
  const titles = settings.getProject(cwd).titles ?? {};
  return listSessions(folder).map((session) => ({
    ...session,
    title: titles[session.id] ?? session.title,
  }));
}

export function loadSession(cwd: string, sessionId: string) {
  const folder = findProjectFolder(cwd, historyRoot());
  if (!folder) throw new Error('No history for this project');
  return loadTranscript(folder, sessionId);
}
