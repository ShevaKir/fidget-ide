import { app } from 'electron';
import log from 'electron-log/main';
import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import treeKill from 'tree-kill';
import { z } from 'zod';
import type { AgentCapabilities } from '../../../shared/agent/capabilities';
import type { AutocompactWindow } from '../../../shared/agent/autocompact';
import type { AgentEvent, ModelSource, RequestResponse } from '../../../shared/agent/events';
import type { ImageAttachment } from '../../../shared/ipc';
import { detectClaude } from '../claude-detect';
import type { AgentProvider, OneShotRequest, SessionHandle, SessionOptions } from '../provider';
import {
  controlAnswer,
  createRefresher,
  observedModelSource,
  parseContextUsage,
  parseAgents,
  parseHooks,
  parseMcpStatus,
  parseSkills,
  parsePermissionRules,
  parseUsage,
  parsePlan,
  parseSettings,
  resolveModelSource,
} from './inspector';
import {
  addMemory,
  listMemory,
  loadMemoryEntry,
  memoryEntryId,
  parseInstructionFiles,
  parseMemoryFolder,
} from './memory';
import { deleteArtifact, listAccountArtifacts } from './artifact-helper';
import { ARTIFACT_ENV } from './artifact-env';
import { locateAgents, locateSkills } from './agent-files';
import { applyRuleChange, isValidRule, sourceForScope } from './permission-rules';
import { settingsFileFor } from './settings-files';
import { ClaudeNormalizer, type PendingRequest } from './normalizer';
import { listLiveSessions, sessionsFolder } from './live-sessions';

/** Tests point this at a folder of their own; the packaged app always reads the CLI's. */
function liveSessionsRoot(): string {
  const override = process.env['FIDGET_CLAUDE_SESSIONS'];
  return override && !app.isPackaged ? override : sessionsFolder();
}

const BASE_ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--permission-prompt-tool',
  'stdio',
  // Hook runs for Agent overview (0.2.3).
  '--include-hook-events',
  // Tells when a message sent during a turn reached the agent.
  '--replay-user-messages',
  // Claude in Chrome: `-p` leaves it off even with claudeInChromeDefaultEnabled (D-160).
  '--chrome',
];

/**
 * Flags only, never `/autocompact`: that command writes the user's settings file (D-151).
 * `auto` passes nothing, so a window the user set in Claude Code still holds.
 */
function autocompactArgs(window: AutocompactWindow): string[] {
  if (window === 'auto') return [];
  if (window === 'off') return ['--settings', JSON.stringify({ autoCompactEnabled: false })];
  return ['--autocompact', String(window)];
}

function buildArgs({ sessionId, resume, mode, model, autocompact }: SessionOptions): string[] {
  return [
    ...BASE_ARGS,
    ...(resume ? ['--resume', sessionId] : ['--session-id', sessionId]),
    '--permission-mode',
    mode,
    ...(model ? ['--model', model] : []),
    ...autocompactArgs(autocompact),
  ];
}

/** Facts recorded for CLI 2.1.318 in the 0.2.0 spike. */
const CAPABILITIES: AgentCapabilities = {
  contextBreakdown: true,
  // TaskCreate and TaskUpdate are off in `-p` unless `--tools` lists every tool by hand.
  taskList: false,
  planDocument: true,
  instructionFiles: true,
  memoryEntries: true,
  permissionReasons: true,
  mcpStatus: true,
  hookRuns: true,
  settingsErrors: true,
  liveUsage: true,
};

/** Plain text stays a string; images need content blocks. */
export function toMessageContent(text: string, images: ImageAttachment[]): unknown {
  if (images.length === 0) return text;
  const blocks = images.map((image) => ({
    type: 'image',
    source: { type: 'base64', media_type: image.mediaType, data: image.data },
  }));
  return text ? [{ type: 'text', text }, ...blocks] : blocks;
}

/** Builds the CLI's answer to a `can_use_tool` request. */
export function toPermissionResult(
  pending: PendingRequest,
  response: RequestResponse,
): Record<string, unknown> {
  switch (response.kind) {
    case 'allow':
      return { behavior: 'allow', updatedInput: pending.input };
    case 'allowAlways':
      // Other suggestions, such as setMode, would silently weaken the session (D-020).
      return {
        behavior: 'allow',
        updatedInput: pending.input,
        updatedPermissions: pending.suggestions.filter((item) => item.type === 'addRules'),
      };
    case 'deny':
      return { behavior: 'deny', message: response.message };
    case 'answer':
      return {
        behavior: 'allow',
        updatedInput: { ...(pending.input as object), answers: response.answers },
      };
  }
}

const STDERR_TAIL_LINES = 5;

/** The answer to `remote_control` with `enabled: true` (research, CLI 2.1.346). */
const remoteControlAnswer = z.object({ session_url: z.string().url() });
const INTERRUPT_TIMEOUT_MS = 5000;
const QUERY_TIMEOUT_MS = 5000;
const INSPECTOR_REFRESH_MS = 1000;
const REFRESHING_EVENTS = new Set<AgentEvent['type']>([
  // A long tool sends nothing until it ends, so the context must update when it starts.
  'tool_call',
  'tool_result',
  'turn_finished',
  'context_compacted',
]);

/** Tools that can write a memory entry; the CLI sends no event of its own (research). */
const WRITING_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);

function writtenFile(name: string, input: unknown): string | null {
  if (!WRITING_TOOLS.has(name) || typeof input !== 'object' || input === null) return null;
  const file = (input as { file_path?: unknown }).file_path;
  return typeof file === 'string' ? file : null;
}

interface PendingQuery {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

function startSession(executable: string, options: SessionOptions): SessionHandle {
  const { cwd, onEvent, onExit } = options;
  const child = execa(executable, buildArgs(options), {
    cwd,
    env: ARTIFACT_ENV,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    buffer: false,
    reject: false,
  });
  const normalizer = new ClaudeNormalizer();
  const stderrTail: string[] = [];
  let stopped = false;
  let interruptTimer: NodeJS.Timeout | undefined;
  let requestCount = 0;
  let chosenModel = options.model;
  let configured: { model: string; source: ModelSource } | null = null;
  let shownSource: ModelSource | null = null;
  /** Kept for when the settings answer arrives after the first reply. */
  let observedModel: string | null = null;
  const queries = new Map<string, PendingQuery>();
  let memoryFolder: string | null = null;
  /** Answered once; a write can arrive before the answer is read. */
  let memoryFolderReady: Promise<string | null> = Promise.resolve(null);
  /** Files being written, by tool call id, until the result arrives. */
  const fileWrites = new Map<string, string>();

  function write(message: unknown): void {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function control(request: Record<string, unknown>): string {
    requestCount += 1;
    const requestId = `fidget-${requestCount}`;
    write({ type: 'control_request', request_id: requestId, request });
    return requestId;
  }

  function query(subtype: string, fields: Record<string, unknown> = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const requestId = control({ subtype, ...fields });
      const timer = setTimeout(() => {
        queries.delete(requestId);
        reject(new Error('No answer from the CLI'));
      }, QUERY_TIMEOUT_MS);
      queries.set(requestId, { resolve, reject, timer });
    });
  }

  /** A failed query leaves the section on its fallback (D-069). */
  async function ask<T>(subtype: string, parse: (raw: unknown) => T): Promise<T | null> {
    try {
      return parse(await query(subtype));
    } catch (error) {
      log.warn(`CLI query ${subtype} failed:`, error instanceof Error ? error.message : error);
      return null;
    }
  }

  function settleQuery(message: unknown): boolean {
    const answer = controlAnswer.safeParse(message);
    if (!answer.success) return false;
    const { request_id: requestId, subtype, response, error } = answer.data.response;
    const pending = queries.get(requestId);
    if (!pending) return true;
    queries.delete(requestId);
    clearTimeout(pending.timer);
    if (subtype === 'success') pending.resolve(response);
    else pending.reject(new Error(error ?? subtype));
    return true;
  }

  function failQueries(): void {
    for (const pending of queries.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('The CLI has exited'));
    }
    queries.clear();
  }

  const inspector = createRefresher(async () => {
    const [rawUsage, usageAnswer, plan] = await Promise.all([
      ask('get_context_usage', (raw) => raw),
      ask('get_usage', parseUsage),
      ask('get_plan', parsePlan),
    ]);
    if (stopped) return;
    const answered = rawUsage !== null;
    const usage = answered ? parseOrNull('context', () => parseContextUsage(rawUsage)) : null;
    const instructions = answered
      ? parseOrNull('memoryFiles', () => parseInstructionFiles(rawUsage, memoryFolder))
      : null;
    const context = usage ?? normalizer.contextFromStream();
    if (context) onEvent({ type: 'context_usage', usage: context });
    if (instructions) onEvent({ type: 'instructions_changed', files: instructions });
    if (usageAnswer) {
      onEvent({ type: 'session_cost', costUsd: usageAnswer.costUsd });
      if (usageAnswer.limits.length > 0) {
        onEvent({ type: 'rate_limits', windows: usageAnswer.limits });
      }
    }
    if (plan !== null) onEvent({ type: 'plan_changed', plan });
  }, INSPECTOR_REFRESH_MS);

  function parseOrNull<T>(what: string, parse: () => T): T | null {
    try {
      return parse();
    } catch (error) {
      log.warn(`Unexpected ${what} answer:`, error instanceof Error ? error.message : error);
      return null;
    }
  }

  async function refreshMemory(): Promise<void> {
    if (!memoryFolder) return;
    try {
      const entries = await listMemory(memoryFolder);
      if (!stopped) onEvent({ type: 'memory_changed', entries });
    } catch (error) {
      log.warn('Cannot read memory:', error instanceof Error ? error.message : error);
    }
  }

  function findMemory(): void {
    memoryFolderReady = ask('get_memory_dialog', parseMemoryFolder).then((folder) => {
      memoryFolder = folder;
      return folder;
    });
    void memoryFolderReady.then(refreshMemory);
  }

  async function showSavedMemory(file: string): Promise<void> {
    const folder = await memoryFolderReady;
    const id = folder && memoryEntryId(folder, file);
    if (!id || stopped) return;
    try {
      onEvent({ type: 'memory_saved', entry: await loadMemoryEntry(folder, id) });
    } catch (error) {
      log.warn('Cannot read the saved memory:', error instanceof Error ? error.message : error);
    }
    await refreshMemory();
  }

  /** A memory write shows as a card once the file is on disk. */
  function followMemoryWrites(event: AgentEvent): void {
    if (event.type === 'tool_call') {
      const file = writtenFile(event.name, event.input);
      if (file) fileWrites.set(event.toolUseId, file);
      return;
    }
    if (event.type !== 'tool_result') return;
    const file = fileWrites.get(event.toolUseId);
    if (!file) return;
    fileWrites.delete(event.toolUseId);
    if (!event.isError) void showSavedMemory(file);
  }

  async function changeMemory(change: (folder: string) => Promise<unknown>): Promise<void> {
    if (!memoryFolder) throw new Error('The agent has no memory folder');
    await change(memoryFolder);
    await refreshMemory();
  }

  async function refreshModelSource(): Promise<void> {
    const settings = await ask('get_settings', parseSettings);
    if (!settings || stopped) return;
    const source = resolveModelSource(chosenModel, process.env, settings.sources);
    configured = settings.model ? { model: settings.model, source } : null;
    onEvent({ type: 'agent_settings', sandbox: settings.sandbox, errors: settings.errors });
    shownSource = source;
    onEvent({ type: 'model_source', source, model: settings.model });
    if (observedModel) followObservedModel(observedModel);
  }

  function followObservedModel(model: string): void {
    observedModel = model;
    if (!configured) return;
    const source = observedModelSource(model, configured.model, configured.source);
    if (source === shownSource) return;
    shownSource = source;
    onEvent({ type: 'model_source', source, model });
  }

  /** MCP status and the rules change rarely: at start and after each turn is enough. */
  async function refreshTools(): Promise<void> {
    const [servers, rules, skills, hooks] = await Promise.all([
      ask('mcp_status', parseMcpStatus),
      ask('list_permission_rules', parsePermissionRules),
      ask('get_skills_dialog', parseSkills),
      ask('get_hooks_listing', parseHooks),
    ]);
    if (stopped) return;
    if (servers) onEvent({ type: 'mcp_changed', servers });
    if (skills) onEvent({ type: 'skills_changed', skills: await locateSkills(skills, cwd) });
    if (hooks) {
      const withFiles = hooks.map(({ rawSource, ...hook }) => {
        const file = settingsFileFor(rawSource, cwd);
        return file ? { ...hook, file } : hook;
      });
      onEvent({ type: 'hooks_changed', hooks: withFiles });
    }
    if (rules) {
      const withFiles = rules.map((rule) => {
        const file = settingsFileFor(rule.source, cwd);
        return file ? { ...rule, file } : rule;
      });
      onEvent({ type: 'permission_rules', rules: withFiles });
    }
  }

  function kill(): void {
    if (child.pid !== undefined) treeKill(child.pid);
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const message: unknown = JSON.parse(line);
      if (settleQuery(message)) return;
      for (const event of normalizer.normalize(message)) {
        if (event.type === 'turn_finished') {
          clearTimeout(interruptTimer);
          void refreshTools();
        }
        onEvent(event);
        if (event.type === 'model_observed') followObservedModel(event.model);
        followMemoryWrites(event);
        if (REFRESHING_EVENTS.has(event.type)) inspector.request();
      }
    } catch (error) {
      log.warn('Skipping unreadable CLI output:', error);
    }
  });

  createInterface({ input: child.stderr }).on('line', (line) => {
    stderrTail.push(line);
    stderrTail.splice(0, stderrTail.length - STDERR_TAIL_LINES);
  });

  // Writing to a dead process raises this instead of throwing from write().
  child.stdin.on('error', (error) => log.warn('CLI stdin failed:', error));

  void child.then((result) => {
    clearTimeout(interruptTimer);
    inspector.cancel();
    failQueries();
    onExit();
    if (stopped) return;
    const detail = stderrTail.join('\n') || `exit code ${String(result.exitCode)}`;
    onEvent({ type: 'error', message: detail });
  });

  // Agents with descriptions, before the first answer (0.2.3).
  void ask('initialize', parseAgents)
    .then((agents) => (agents ? locateAgents(agents, cwd) : null))
    .then((agents) => {
      if (agents && !stopped) onEvent({ type: 'agents_changed', agents });
    });
  inspector.request();
  void refreshModelSource();
  void refreshTools();
  findMemory();

  return {
    send(text, images) {
      const message = { role: 'user', content: toMessageContent(text, images) };
      write({ type: 'user', message, parent_tool_use_id: null, session_id: '' });
    },
    sendNow(id, text) {
      normalizer.expectReplay(id, text);
      const message = { role: 'user', content: toMessageContent(text, []) };
      // "next" waits for the current step; "now" would cancel the turn.
      write({
        type: 'user',
        message,
        parent_tool_use_id: null,
        session_id: '',
        uuid: id,
        priority: 'next',
      });
    },
    interrupt() {
      normalizer.markInterruptRequested();
      control({ subtype: 'interrupt' });
      // A stuck CLI must not leave Stop without effect.
      interruptTimer = setTimeout(kill, INTERRUPT_TIMEOUT_MS);
    },
    respond(requestId, response) {
      const pending = normalizer.takePending(requestId);
      // The CLI may have withdrawn the request while the user was answering.
      if (!pending) return;
      const result = {
        subtype: 'success',
        request_id: requestId,
        response: toPermissionResult(pending, response),
      };
      write({ type: 'control_response', response: result });
    },
    setMode(mode) {
      control({ subtype: 'set_permission_mode', mode });
    },
    setModel(model) {
      // Without a model the CLI goes back to its configured default.
      control({ subtype: 'set_model', ...(model ? { model } : {}) });
      chosenModel = model;
      void refreshModelSource();
    },
    remember: (text) => changeMemory((folder) => addMemory(folder, text)),
    async setRemoteControl(enabled) {
      if (!enabled) {
        await query('remote_control', { enabled: false }).catch((error: unknown) =>
          log.warn('Remote Control off failed:', error),
        );
        onEvent({ type: 'remote_control', remote: { status: 'off' } });
        return;
      }
      onEvent({ type: 'remote_control', remote: { status: 'connecting' } });
      try {
        const answer = remoteControlAnswer.parse(await query('remote_control', { enabled: true }));
        onEvent({
          type: 'remote_control',
          remote: { status: 'connecting', url: answer.session_url },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onEvent({ type: 'remote_control', remote: { status: 'failed', error: message } });
      }
    },
    async mcpAction(server, action) {
      try {
        if (action === 'reconnect') await query('mcp_reconnect', { serverName: server });
        else await query('mcp_toggle', { serverName: server, enabled: action === 'enable' });
      } finally {
        await refreshTools();
      }
    },
    async changePermissionRule(change) {
      if (!isValidRule(change.rule)) throw new Error('Not a permission rule');
      const file = settingsFileFor(sourceForScope(change.scope), cwd);
      if (!file) throw new Error('No settings file for this level');
      const text = existsSync(file) ? await readFile(file, 'utf8') : '';
      const next = applyRuleChange(text, change);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, next);
      await refreshTools();
      // The CLI notices the file through its own watcher, a moment later.
      setTimeout(() => void refreshTools(), RULES_SETTLE_MS);
    },
    refreshInspector() {
      inspector.request();
      void refreshMemory();
    },
    stop() {
      stopped = true;
      clearTimeout(interruptTimer);
      inspector.cancel();
      kill();
    },
  };
}

const ONE_SHOT_TIMEOUT_MS = 60_000;
/** How long the CLI's settings watcher takes to see a changed file, with room to spare. */
const RULES_SETTLE_MS = 1500;
const oneShotResult = z.object({ is_error: z.boolean().optional(), result: z.string() });

/**
 * `claude -p` on haiku with no tools, no MCP servers and no saved session. Its own short
 * system prompt replaces the CLI's: about 7.6k tokens and 3 s per commit message
 * (research, claude-cli.md).
 */
async function askOnce(executable: string, request: OneShotRequest): Promise<string> {
  const { stdout } = await execa(
    executable,
    [
      '-p',
      '--model',
      'haiku',
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--system-prompt',
      request.system,
      '--output-format',
      'json',
      request.prompt,
    ],
    { cwd: request.cwd, input: request.input, timeout: ONE_SHOT_TIMEOUT_MS },
  );
  const answer = oneShotResult.parse(JSON.parse(stdout));
  if (answer.is_error) throw new Error(answer.result || 'Claude Code could not answer');
  // A model sometimes wraps the answer in a code fence despite the instruction.
  return answer.result.replace(/^```\w*\n([\s\S]*?)\n```$/, '$1').trim();
}

export const claudeProvider: AgentProvider = {
  id: 'claude-code',
  detect: detectClaude,
  startSession,
  capabilities: () => CAPABILITIES,
  listLiveSessions: (cwd) => listLiveSessions(cwd, liveSessionsRoot()),
  ask: askOnce,
  deleteArtifact,
  listAccountArtifacts,
};
