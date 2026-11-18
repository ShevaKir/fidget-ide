import { app, shell, type WebContents } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AgentEvent,
  McpAction,
  PermissionMode,
  RequestResponse,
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
import { shortenHome } from '../env/shorten-home';
import { settings } from '../settings';
import { agentState } from './agent-state';
import { findProjectFolder, listSessions, loadTranscript } from './claude/history';
import { deleteMemory } from './claude/memory';
import { claudeProvider } from './claude/provider';
import type { SessionHandle } from './provider';

interface RunningSession {
  owner: WebContents;
  handle: SessionHandle;
}

const running = new Map<string, RunningSession>();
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

function historyRoot(): string | undefined {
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

  const handle = claudeProvider.startSession(install.path, {
    cwd,
    sessionId,
    resume: config.resume || started.has(sessionId),
    mode: config.mode,
    model: config.model,
    onEvent: (event) => {
      if (event.type === 'rate_limits') {
        agentState.updateLimits(event.windows);
        return;
      }
      if (event.type === 'instructions_changed') agentState.updateInstructions(event.files);
      rememberEditable(contents, event);
      if (!contents.isDestroyed()) {
        contents.send(IpcChannel.AgentEvent, { sessionId, event });
      }
    },
    onExit: () => running.delete(sessionId),
  });
  started.add(sessionId);
  running.set(sessionId, { owner: contents, handle });
  return handle;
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
  const handle =
    owned(contents, sessionId) ?? (await startSession(contents, cwd, sessionId, config));
  handle.send(text, images);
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
  owned(contents, sessionId)?.respond(requestId, response);
}

/** Before the first message there is no process yet; the choice goes in with that message. */
export function setSessionMode(
  contents: WebContents,
  sessionId: string,
  mode: PermissionMode,
): void {
  owned(contents, sessionId)?.setMode(mode);
}

export function setSessionModel(
  contents: WebContents,
  sessionId: string,
  model: string | null,
): void {
  owned(contents, sessionId)?.setModel(model);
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

export async function writeAgentFile(
  contents: WebContents,
  file: string,
  text: string,
): Promise<void> {
  editableKind(contents, file);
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

export function mcpAction(
  contents: WebContents,
  sessionId: string,
  server: string,
  action: McpAction,
): Promise<void> {
  return requireOwned(contents, sessionId).mcpAction(server, action);
}

export function remember(contents: WebContents, sessionId: string, text: string) {
  return requireOwned(contents, sessionId).remember(text);
}

export function closeSession(contents: WebContents, sessionId: string): void {
  owned(contents, sessionId)?.stop();
  running.delete(sessionId);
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
    }
  }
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
