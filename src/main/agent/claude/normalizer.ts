import { z } from 'zod';
import type { AgentEvent } from '../../../shared/agent/events';

const initMessage = z.object({
  type: z.literal('system'),
  subtype: z.literal('init'),
  session_id: z.string(),
  model: z.string(),
  claude_code_version: z.string(),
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
        },
      ];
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
      return content.flatMap((block): AgentEvent[] => {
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
