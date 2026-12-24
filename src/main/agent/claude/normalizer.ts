import { z } from 'zod';
import type {
  AgentEvent,
  AgentTask,
  AgentTaskStatus,
  ContextUsage,
  PermissionMode,
  HookRun,
  McpServer,
  PermissionDecision,
  PermissionReason,
  Question,
  RateLimitWindow,
} from '../../../shared/agent/events';
import { rateLimitWindowIds } from '../../../shared/agent/events';
import { ArtifactReader } from './artifacts';
import { clampPercent, toMcpStatus } from './inspector';

const initMessage = z.object({
  type: z.literal('system'),
  subtype: z.literal('init'),
  session_id: z.string(),
  model: z.string(),
  claude_code_version: z.string(),
  slash_commands: z.array(z.string()).optional(),
  mcp_servers: z.array(z.object({ name: z.string(), status: z.string() })).optional(),
  skills: z.array(z.string()).optional(),
  agents: z.array(z.string()).optional(),
});

const commandsChanged = z.object({
  type: z.literal('system'),
  subtype: z.literal('commands_changed'),
  commands: z.array(z.object({ name: z.string() })),
});

const messageStart = z.object({
  type: z.literal('stream_event'),
  event: z.object({
    type: z.literal('message_start'),
    message: z.object({ id: z.string() }),
  }),
});

const textDelta = z.object({
  type: z.literal('stream_event'),
  event: z.object({
    type: z.literal('content_block_delta'),
    delta: z.object({ type: z.literal('text_delta'), text: z.string() }),
  }),
});

const contentBlock = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  thinking: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z.unknown().optional(),
});

const assistantMessage = z.object({
  type: z.literal('assistant'),
  thinking_duration_ms: z.number().optional(),
  message: z.object({
    id: z.string(),
    model: z.string().optional(),
    content: z.array(contentBlock),
    usage: z
      .object({
        input_tokens: z.number().optional(),
        output_tokens: z.number().optional(),
        cache_read_input_tokens: z.number().optional(),
        cache_creation_input_tokens: z.number().optional(),
      })
      .optional(),
  }),
  // Subagent output arrives in the same stream; it gets its own block in stage 0.2.3.
  parent_tool_use_id: z.string().nullable().optional(),
});

const resultMessage = z.object({
  type: z.literal('result'),
  is_error: z.boolean(),
  result: z.string().optional(),
  subtype: z.string(),
  total_cost_usd: z.number().optional(),
  modelUsage: z.record(z.string(), z.object({ contextWindow: z.number().optional() })).optional(),
});

const toolResultBlock = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown(),
  is_error: z.boolean().optional(),
});

const resultMeta = z.object({
  id: z.string(),
  permission_decision: z
    .object({
      decision: z.string(),
      source: z.string().optional(),
      reason_type: z.string().optional(),
    })
    .optional(),
  remedy: z.object({ kind: z.string() }).optional(),
});

const permissionDenied = z.object({
  type: z.literal('system'),
  subtype: z.literal('permission_denied'),
  tool_name: z.string(),
  tool_use_id: z.string(),
  decision_reason_type: z.string().optional(),
});

/** Remote Control's link to claude.ai: `ready`, then `connected`. */
const bridgeState = z.object({
  type: z.literal('system'),
  subtype: z.literal('bridge_state'),
  state: z.string(),
});

const hookStarted = z.object({
  type: z.literal('system'),
  subtype: z.literal('hook_started'),
  hook_id: z.string(),
  hook_name: z.string(),
});

const hookResponse = z.object({
  type: z.literal('system'),
  subtype: z.literal('hook_response'),
  hook_id: z.string(),
  hook_name: z.string(),
  exit_code: z.number().nullable().optional(),
  outcome: z.string().optional(),
  stderr: z.string().optional(),
});

const userMessage = z.object({
  type: z.literal('user'),
  message: z.object({ content: z.array(z.unknown()) }),
  parent_tool_use_id: z.string().nullable().optional(),
  // The live stream and the history file spell this differently.
  tool_use_result: z.unknown().optional(),
  toolUseResult: z.unknown().optional(),
  tool_result_meta: z.array(z.unknown()).optional(),
});

/** `--replay-user-messages`: the CLI took a message from stdin. Only its id matters. */
const replayedUser = z.object({
  type: z.literal('user'),
  isReplay: z.literal(true),
  uuid: z.string(),
});

const compactBoundary = z.object({
  type: z.literal('system'),
  subtype: z.literal('compact_boundary'),
});

const planInput = z.object({ plan: z.string() });

const taskRecord = z.object({
  id: z.string(),
  subject: z.string(),
  status: z.string().optional(),
});
const taskSaved = z.object({ task: taskRecord });
const taskStatusChanged = z.object({
  taskId: z.string(),
  statusChange: z.object({ to: z.string() }),
});
const taskSnapshot = z.object({ tasks: z.array(taskRecord) });

const tasksChanged = z.object({
  type: z.literal('system'),
  subtype: z.literal('background_tasks_changed'),
  tasks: z.array(z.unknown()),
});

const permissionSuggestion = z.looseObject({ type: z.string() });

const canUseTool = z.object({
  type: z.literal('control_request'),
  request_id: z.string(),
  request: z.object({
    subtype: z.literal('can_use_tool'),
    tool_name: z.string(),
    tool_use_id: z.string().optional(),
    input: z.unknown().optional(),
    description: z.string().optional(),
    permission_suggestions: z.array(permissionSuggestion).nullable().optional(),
    decision_reason: z.string().optional(),
    suppress_always_allow_rule: z.boolean().optional(),
    default_to_no: z.boolean().optional(),
  }),
});

const cancelRequest = z.object({
  type: z.literal('control_cancel_request'),
  request_id: z.string(),
});

const statusMessage = z.object({
  type: z.literal('system'),
  subtype: z.literal('status'),
  permissionMode: z.string().optional(),
});

const questionInput = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.object({ label: z.string(), description: z.string().optional() })),
      multiSelect: z.boolean().optional(),
    }),
  ),
});

const limitWindow = z.object({
  utilization: z.number().nullable().optional(),
  resetsAt: z.number().nullable().optional(),
});
const rateLimitEvent = z.object({
  type: z.literal('rate_limit_event'),
  rate_limit_info: z.object({
    rateLimitType: z.string().optional(),
    utilization: z.number().nullable().optional(),
    resetsAt: z.number().nullable().optional(),
    unifiedWindows: z.record(z.string(), limitWindow.nullable()).optional(),
  }),
});

/** Here utilization is a share of 1 and the reset time is in Unix seconds. */
function toLimitWindows(
  info: z.infer<typeof rateLimitEvent>['rate_limit_info'],
): RateLimitWindow[] {
  const windows = info.unifiedWindows ?? {
    ...(info.rateLimitType ? { [info.rateLimitType]: info } : {}),
  };
  return rateLimitWindowIds.flatMap((id): RateLimitWindow[] => {
    const window = windows[id];
    if (typeof window?.utilization !== 'number') return [];
    const resetsAt = window.resetsAt ? new Date(window.resetsAt * 1000).toISOString() : null;
    return [{ id, percent: clampPercent(window.utilization * 100), resetsAt }];
  });
}

const HOOK_MESSAGE_CHARS = 300;

function toReason(reasonType: string | undefined): PermissionReason {
  if (reasonType === 'classifier') return 'classifier';
  if (reasonType === 'mode') return 'mode';
  if (reasonType === 'hook') return 'hook';
  // `other` with a config source covers allow rules and the CLI's built-in safe commands.
  if (reasonType === 'rule' || reasonType === 'other' || reasonType === 'subcommandResults') {
    return 'rule';
  }
  return 'other';
}

function hookMessage(stderr: string | undefined): string | undefined {
  const text = stderr?.trim();
  if (!text) return undefined;
  return text.length > HOOK_MESSAGE_CHARS ? `…${text.slice(-HOOK_MESSAGE_CHARS)}` : text;
}

/** What the CLI needs back to answer a request; kept in main, not sent to the UI. */
export interface PendingRequest {
  input: unknown;
  suggestions: z.infer<typeof permissionSuggestion>[];
}

function toQuestions(input: z.infer<typeof questionInput>): Question[] {
  return input.questions.map((item) => ({
    question: item.question,
    options: item.options.map((option) => ({
      label: option.label,
      ...(option.description === undefined ? {} : { description: option.description }),
    })),
    multiSelect: item.multiSelect === true,
  }));
}

function toPermissionMode(mode: string | undefined): PermissionMode | null {
  if (mode === 'default' || mode === 'manual') return 'manual';
  if (mode === 'acceptEdits' || mode === 'auto' || mode === 'plan') return mode;
  return null;
}

function toTaskStatus(status: string | undefined): AgentTaskStatus | null {
  if (status === 'pending' || status === 'in_progress' || status === 'completed') return status;
  return null;
}

/** Tool output is a string or a list of content blocks. */
function toolOutputText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block: { text?: unknown }) => (typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n');
}

/** Turns CLI stream-json messages into AgentEvents. Unknown messages are skipped. */
export class ClaudeNormalizer {
  private messageId: string | null = null;
  private startedSessionId: string | null = null;
  private interruptRequested = false;
  private readonly pending = new Map<string, PendingRequest>();
  /** Messages sent during a turn, by uuid, until their replay shows the CLI took them. */
  private readonly sentNow = new Map<string, string>();
  private readonly tasks = new Map<string, AgentTask>();
  private lastContextTokens: number | null = null;
  /** Main-session tool calls, to name the tool in a later decision. */
  private readonly calls = new Map<string, { name: string; input: unknown }>();
  /** Tool calls the user was asked about. */
  private readonly asked = new Set<string>();
  private readonly decided = new Set<string>();
  private contextWindow: number | null = null;
  private readonly artifacts = new ArtifactReader();

  takePending(requestId: string): PendingRequest | undefined {
    const request = this.pending.get(requestId);
    this.pending.delete(requestId);
    return request;
  }

  expectReplay(id: string, text: string): void {
    this.sentNow.set(id, text);
  }

  /** The CLI reports an interrupted turn as a failure; this tells the two apart. */
  markInterruptRequested(): void {
    this.interruptRequested = true;
  }

  private decisionFrom(raw: unknown): AgentEvent[] {
    const meta = resultMeta.safeParse(raw);
    const decision = meta.success ? meta.data.permission_decision : undefined;
    if (!meta.success || !decision) return [];
    const call = this.calls.get(meta.data.id);
    const reason = this.asked.has(meta.data.id) ? 'user' : toReason(decision.reason_type);
    const sandboxBlocked = meta.data.remedy?.kind === 'sandbox_violation';
    return this.decide(meta.data.id, call?.name ?? '', decision.decision === 'accept', reason, {
      sandboxBlocked,
    });
  }

  /** One decision per call: the stream may report the same one twice. */
  private decide(
    toolUseId: string,
    tool: string,
    allowed: boolean,
    reason: PermissionReason,
    { sandboxBlocked = false } = {},
  ): AgentEvent[] {
    if (this.decided.has(toolUseId) && !sandboxBlocked) return [];
    this.decided.add(toolUseId);
    const call = this.calls.get(toolUseId);
    const decision: PermissionDecision = {
      toolUseId,
      tool: call?.name ?? tool,
      input: call?.input ?? null,
      allowed,
      reason,
      ...(sandboxBlocked ? { sandboxBlocked } : {}),
    };
    return [{ type: 'permission_decision', decision }];
  }

  /** Totals taken from the stream, for when the CLI stops answering context queries. */
  contextFromStream(): ContextUsage | null {
    if (this.lastContextTokens === null || !this.contextWindow) return null;
    return {
      usedTokens: this.lastContextTokens,
      maxTokens: this.contextWindow,
      percent: Math.round((this.lastContextTokens / this.contextWindow) * 100),
      categories: [],
    };
  }

  private trackTasks(result: unknown): AgentEvent[] {
    const saved = taskSaved.safeParse(result);
    const changed = taskStatusChanged.safeParse(result);
    const snapshot = taskSnapshot.safeParse(result);
    const records = saved.success ? [saved.data.task] : snapshot.success ? snapshot.data.tasks : [];

    if (snapshot.success) this.tasks.clear();
    for (const { id, subject, status } of records) {
      const known = this.tasks.get(id)?.status ?? 'pending';
      this.tasks.set(id, { id, subject, status: toTaskStatus(status) ?? known });
    }
    if (changed.success) {
      const { taskId, statusChange } = changed.data;
      const task = this.tasks.get(taskId);
      const status = toTaskStatus(statusChange.to);
      if (task && status) this.tasks.set(taskId, { ...task, status });
      else this.tasks.delete(taskId);
    }
    if (records.length === 0 && !changed.success) return [];
    return [{ type: 'agent_tasks_changed', tasks: [...this.tasks.values()] }];
  }

  normalize(message: unknown): AgentEvent[] {
    const init = initMessage.safeParse(message);
    if (init.success) {
      // The CLI repeats init on every turn.
      if (this.startedSessionId === init.data.session_id) return [];
      this.startedSessionId = init.data.session_id;
      const servers: McpServer[] = (init.data.mcp_servers ?? []).map((server) => ({
        name: server.name,
        status: toMcpStatus(server.status),
      }));
      return [
        {
          type: 'session_started',
          sessionId: init.data.session_id,
          model: init.data.model,
          cliVersion: init.data.claude_code_version,
          commands: init.data.slash_commands ?? [],
        },
        { type: 'mcp_changed', servers },
        ...(init.data.skills
          ? [
              {
                type: 'skills_changed' as const,
                skills: init.data.skills.map((name) => ({ name })),
              },
            ]
          : []),
        ...(init.data.agents
          ? [
              {
                type: 'agents_changed' as const,
                agents: init.data.agents.map((name) => ({ name })),
              },
            ]
          : []),
      ];
    }

    const changed = commandsChanged.safeParse(message);
    if (changed.success) {
      return [{ type: 'commands_changed', commands: changed.data.commands.map((c) => c.name) }];
    }

    const permission = canUseTool.safeParse(message);
    if (permission.success) {
      const { request_id: requestId, request } = permission.data;
      const suggestions = request.permission_suggestions ?? [];
      this.pending.set(requestId, { input: request.input, suggestions });
      if (request.tool_use_id) this.asked.add(request.tool_use_id);

      if (request.tool_name === 'AskUserQuestion') {
        const input = questionInput.safeParse(request.input);
        if (input.success) {
          return [{ type: 'question_request', requestId, questions: toQuestions(input.data) }];
        }
      }
      const artifact = this.artifacts.request(request);
      return [
        {
          type: 'permission_request',
          request: {
            requestId,
            ...(request.tool_use_id === undefined ? {} : { toolUseId: request.tool_use_id }),
            tool: request.tool_name,
            input: this.artifacts.visibleInput(request.tool_name, request.input),
            ...(request.description === undefined ? {} : { description: request.description }),
            canAlwaysAllow:
              !request.suppress_always_allow_rule &&
              suggestions.some((item) => item.type === 'addRules'),
            ...(request.default_to_no ? { dangerous: true } : {}),
            ...(artifact ? { artifact } : {}),
          },
        },
      ];
    }

    const cancelled = cancelRequest.safeParse(message);
    if (cancelled.success) {
      this.pending.delete(cancelled.data.request_id);
      return [{ type: 'request_cancelled', requestId: cancelled.data.request_id }];
    }

    const listed = this.artifacts.listed(message);
    if (listed) return [listed];

    if (compactBoundary.safeParse(message).success) return [{ type: 'context_compacted' }];

    const bridge = bridgeState.safeParse(message);
    if (bridge.success) {
      // Only `ready` and `connected` were seen; anything else is still on its way.
      const status = bridge.data.state === 'connected' ? 'connected' : 'connecting';
      return [{ type: 'remote_control', remote: { status } }];
    }

    const status = statusMessage.safeParse(message);
    if (status.success) {
      const mode = toPermissionMode(status.data.permissionMode);
      return mode ? [{ type: 'mode_changed', mode }] : [];
    }

    const start = messageStart.safeParse(message);
    if (start.success) {
      this.messageId = start.data.event.message.id;
      return [];
    }

    const delta = textDelta.safeParse(message);
    if (delta.success) {
      if (!this.messageId) return [];
      return [
        { type: 'assistant_delta', messageId: this.messageId, text: delta.data.event.delta.text },
      ];
    }

    const assistant = assistantMessage.safeParse(message);
    if (assistant.success) {
      const { id, content } = assistant.data.message;
      const parent = assistant.data.parent_tool_use_id;
      for (const block of content) {
        if (block.type === 'tool_use' && block.id && block.name) {
          this.artifacts.called(block.id, block.name, block.input);
        }
      }
      // A subagent's text and thinking stay inside it; only its tool calls are shown.
      if (parent) {
        return content.flatMap((block): AgentEvent[] =>
          block.type === 'tool_use' && block.id && block.name
            ? [
                {
                  type: 'tool_call',
                  toolUseId: block.id,
                  name: block.name,
                  input: block.input,
                  parentToolUseId: parent,
                },
              ]
            : [],
        );
      }
      const durationMs = assistant.data.thinking_duration_ms;
      const model = assistant.data.message.model;
      const usage = assistant.data.message.usage;
      if (usage) {
        this.lastContextTokens =
          (usage.input_tokens ?? 0) +
          (usage.output_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0);
      }
      const events: AgentEvent[] = model ? [{ type: 'model_observed', model }] : [];
      const blocks = content.flatMap((block): AgentEvent[] => {
        if (block.type === 'text' && block.text) {
          return [{ type: 'assistant_text', messageId: id, text: block.text }];
        }
        if (block.type === 'thinking') {
          return [
            {
              type: 'thinking',
              messageId: id,
              text: block.thinking ?? '',
              ...(durationMs === undefined ? {} : { durationMs }),
            },
          ];
        }
        if (block.type === 'tool_use' && block.id && block.name) {
          this.calls.set(block.id, { name: block.name, input: block.input });
          const call: AgentEvent = {
            type: 'tool_call',
            toolUseId: block.id,
            name: block.name,
            input: block.input,
          };
          const plan = block.name === 'ExitPlanMode' ? planInput.safeParse(block.input) : null;
          return plan?.success ? [call, { type: 'plan_changed', plan: plan.data.plan }] : [call];
        }
        return [];
      });
      return [...events, ...blocks];
    }

    // Every message from stdin comes back; the app already shows the ones it sent between turns.
    const replay = replayedUser.safeParse(message);
    if (replay.success) {
      const text = this.sentNow.get(replay.data.uuid);
      if (text === undefined) return [];
      this.sentNow.delete(replay.data.uuid);
      return [{ type: 'user_message', id: replay.data.uuid, text }];
    }

    const user = userMessage.safeParse(message);
    if (user.success) {
      const parent = user.data.parent_tool_use_id;
      const toolData = user.data.tool_use_result ?? user.data.toolUseResult;
      const results = user.data.message.content.flatMap((block): AgentEvent[] => {
        const parsed = toolResultBlock.safeParse(block);
        if (!parsed.success) return [];
        const artifact = parsed.data.is_error
          ? null
          : this.artifacts.finished(
              parsed.data.tool_use_id,
              toolOutputText(parsed.data.content),
              toolData,
            );
        return [
          {
            type: 'tool_result',
            toolUseId: parsed.data.tool_use_id,
            output: toolOutputText(parsed.data.content),
            isError: parsed.data.is_error === true,
            ...(parent ? { parentToolUseId: parent } : {}),
          },
          ...(artifact ? [artifact] : []),
        ];
      });
      if (parent) return results;
      const decisions = (user.data.tool_result_meta ?? []).flatMap((raw) => this.decisionFrom(raw));
      return [...decisions, ...results, ...this.trackTasks(toolData)];
    }

    const denied = permissionDenied.safeParse(message);
    if (denied.success) {
      const { tool_use_id: id, tool_name: tool, decision_reason_type: reasonType } = denied.data;
      return this.decide(id, tool, false, toReason(reasonType));
    }

    const started = hookStarted.safeParse(message);
    if (started.success) {
      const run: HookRun = {
        id: started.data.hook_id,
        name: started.data.hook_name,
        status: 'running',
      };
      return [{ type: 'hook_run', run }];
    }

    const response = hookResponse.safeParse(message);
    if (response.success) {
      const { hook_id: id, hook_name: name, exit_code: exitCode, outcome, stderr } = response.data;
      const failed = outcome === 'error' || (typeof exitCode === 'number' && exitCode !== 0);
      const message = failed ? hookMessage(stderr) : undefined;
      const run: HookRun = {
        id,
        name,
        status: failed ? 'error' : 'success',
        ...(typeof exitCode === 'number' ? { exitCode } : {}),
        ...(message ? { message } : {}),
      };
      return [{ type: 'hook_run', run }];
    }

    const limits = rateLimitEvent.safeParse(message);
    if (limits.success) {
      const windows = toLimitWindows(limits.data.rate_limit_info);
      return windows.length > 0 ? [{ type: 'rate_limits', windows }] : [];
    }

    const tasks = tasksChanged.safeParse(message);
    if (tasks.success) return [{ type: 'tasks_changed', count: tasks.data.tasks.length }];

    const result = resultMessage.safeParse(message);
    if (result.success) {
      const { is_error: isError, result: text, subtype, modelUsage } = result.data;
      const interrupted = this.interruptRequested && subtype === 'error_during_execution';
      this.interruptRequested = false;
      const window = Object.values(modelUsage ?? {}).find((item) => item.contextWindow);
      this.contextWindow = window?.contextWindow ?? this.contextWindow;
      const cost = result.data.total_cost_usd;
      const costEvents: AgentEvent[] =
        cost === undefined ? [] : [{ type: 'session_cost', costUsd: cost }];
      if (interrupted) return [...costEvents, { type: 'turn_finished', outcome: 'interrupted' }];
      return [
        ...costEvents,
        isError
          ? { type: 'turn_finished', outcome: 'error', message: text ?? subtype }
          : { type: 'turn_finished', outcome: 'success' },
      ];
    }

    return [];
  }
}
