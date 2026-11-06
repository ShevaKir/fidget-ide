import { z } from 'zod';
import type { AgentEvent, PermissionMode, Question } from '../../../shared/agent/events';

const initMessage = z.object({
  type: z.literal('system'),
  subtype: z.literal('init'),
  session_id: z.string(),
  model: z.string(),
  claude_code_version: z.string(),
  slash_commands: z.array(z.string()).optional(),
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
  }),
  // Subagent output arrives in the same stream; it gets its own block in stage 0.2.3.
  parent_tool_use_id: z.string().nullable().optional(),
});

const resultMessage = z.object({
  type: z.literal('result'),
  is_error: z.boolean(),
  result: z.string().optional(),
  subtype: z.string(),
});

const toolResultBlock = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown(),
  is_error: z.boolean().optional(),
});

const userMessage = z.object({
  type: z.literal('user'),
  message: z.object({ content: z.array(z.unknown()) }),
  parent_tool_use_id: z.string().nullable().optional(),
});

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

  takePending(requestId: string): PendingRequest | undefined {
    const request = this.pending.get(requestId);
    this.pending.delete(requestId);
    return request;
  }

  /** The CLI reports an interrupted turn as a failure; this tells the two apart. */
  markInterruptRequested(): void {
    this.interruptRequested = true;
  }

  normalize(message: unknown): AgentEvent[] {
    const init = initMessage.safeParse(message);
    if (init.success) {
      // The CLI repeats init on every turn.
      if (this.startedSessionId === init.data.session_id) return [];
      this.startedSessionId = init.data.session_id;
      return [
        {
          type: 'session_started',
          sessionId: init.data.session_id,
          model: init.data.model,
          cliVersion: init.data.claude_code_version,
          commands: init.data.slash_commands ?? [],
        },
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

      if (request.tool_name === 'AskUserQuestion') {
        const input = questionInput.safeParse(request.input);
        if (input.success) {
          return [{ type: 'question_request', requestId, questions: toQuestions(input.data) }];
        }
      }
      return [
        {
          type: 'permission_request',
          request: {
            requestId,
            ...(request.tool_use_id === undefined ? {} : { toolUseId: request.tool_use_id }),
            tool: request.tool_name,
            input: request.input,
            ...(request.description === undefined ? {} : { description: request.description }),
            canAlwaysAllow: suggestions.some((item) => item.type === 'addRules'),
          },
        },
      ];
    }

    const cancelled = cancelRequest.safeParse(message);
    if (cancelled.success) {
      this.pending.delete(cancelled.data.request_id);
      return [{ type: 'request_cancelled', requestId: cancelled.data.request_id }];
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
      if (assistant.data.parent_tool_use_id) return [];
      const { id, content } = assistant.data.message;
      const durationMs = assistant.data.thinking_duration_ms;
      const model = assistant.data.message.model;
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
          return [{ type: 'tool_call', toolUseId: block.id, name: block.name, input: block.input }];
        }
        return [];
      });
      return [...events, ...blocks];
    }

    const user = userMessage.safeParse(message);
    if (user.success) {
      if (user.data.parent_tool_use_id) return [];
      return user.data.message.content.flatMap((block): AgentEvent[] => {
        const parsed = toolResultBlock.safeParse(block);
        if (!parsed.success) return [];
        return [
          {
            type: 'tool_result',
            toolUseId: parsed.data.tool_use_id,
            output: toolOutputText(parsed.data.content),
            isError: parsed.data.is_error === true,
          },
        ];
      });
    }

    const tasks = tasksChanged.safeParse(message);
    if (tasks.success) return [{ type: 'tasks_changed', count: tasks.data.tasks.length }];

    const result = resultMessage.safeParse(message);
    if (result.success) {
      const { is_error: isError, result: text, subtype } = result.data;
      const interrupted = this.interruptRequested && subtype === 'error_during_execution';
      this.interruptRequested = false;
      if (interrupted) return [{ type: 'turn_finished', outcome: 'interrupted' }];
      return [
        isError
          ? { type: 'turn_finished', outcome: 'error', message: text ?? subtype }
          : { type: 'turn_finished', outcome: 'success' },
      ];
    }

    return [];
  }
}
