import log from 'electron-log/main';
import { execa } from 'execa';
import { createInterface } from 'node:readline';
import treeKill from 'tree-kill';
import type { AgentCapabilities } from '../../../shared/agent/capabilities';
import type { AgentEvent, ModelSource, RequestResponse } from '../../../shared/agent/events';
import type { ImageAttachment } from '../../../shared/ipc';
import { detectClaude } from '../claude-detect';
import type { AgentProvider, SessionHandle, SessionOptions } from '../provider';
import {
  controlAnswer,
  createRefresher,
  observedModelSource,
  parseContextUsage,
  parseCost,
  parsePlan,
  parseSettings,
  resolveModelSource,
} from './inspector';
import { ClaudeNormalizer, type PendingRequest } from './normalizer';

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
];

function buildArgs({ sessionId, resume, mode, model }: SessionOptions): string[] {
  return [
    ...BASE_ARGS,
    ...(resume ? ['--resume', sessionId] : ['--session-id', sessionId]),
    '--permission-mode',
    mode,
    ...(model ? ['--model', model] : []),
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

interface PendingQuery {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

function startSession(executable: string, options: SessionOptions): SessionHandle {
  const { cwd, onEvent, onExit } = options;
  const child = execa(executable, buildArgs(options), {
    cwd,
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
  const queries = new Map<string, PendingQuery>();

  function write(message: unknown): void {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function control(request: Record<string, unknown>): string {
    requestCount += 1;
    const requestId = `fidget-${requestCount}`;
    write({ type: 'control_request', request_id: requestId, request });
    return requestId;
  }

  function query(subtype: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const requestId = control({ subtype });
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
    const [usage, cost, plan] = await Promise.all([
      ask('get_context_usage', parseContextUsage),
      ask('get_usage', parseCost),
      ask('get_plan', parsePlan),
    ]);
    if (stopped) return;
    const context = usage ?? normalizer.contextFromStream();
    if (context) onEvent({ type: 'context_usage', usage: context });
    if (cost !== null) onEvent({ type: 'session_cost', costUsd: cost });
    if (plan !== null) onEvent({ type: 'plan_changed', plan });
  }, INSPECTOR_REFRESH_MS);

  async function refreshModelSource(): Promise<void> {
    const settings = await ask('get_settings', parseSettings);
    if (!settings || stopped) return;
    const source = resolveModelSource(chosenModel, process.env, settings.sources);
    configured = settings.model ? { model: settings.model, source } : null;
    shownSource = source;
    onEvent({ type: 'model_source', source, model: settings.model });
  }

  function followObservedModel(model: string): void {
    if (!configured) return;
    const source = observedModelSource(model, configured.model, configured.source);
    if (source === shownSource) return;
    shownSource = source;
    onEvent({ type: 'model_source', source, model: null });
  }

  function kill(): void {
    if (child.pid !== undefined) treeKill(child.pid);
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const message: unknown = JSON.parse(line);
      if (settleQuery(message)) return;
      for (const event of normalizer.normalize(message)) {
        if (event.type === 'turn_finished') clearTimeout(interruptTimer);
        onEvent(event);
        if (event.type === 'model_observed') followObservedModel(event.model);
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

  inspector.request();
  void refreshModelSource();

  return {
    send(text, images) {
      const message = { role: 'user', content: toMessageContent(text, images) };
      write({ type: 'user', message, parent_tool_use_id: null, session_id: '' });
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
    stop() {
      stopped = true;
      clearTimeout(interruptTimer);
      inspector.cancel();
      kill();
    },
  };
}

export const claudeProvider: AgentProvider = {
  id: 'claude-code',
  detect: detectClaude,
  startSession,
  capabilities: () => CAPABILITIES,
};
