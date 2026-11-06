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

const assistantMessage = z.object({
  type: z.literal('assistant'),
  message: z.object({
    id: z.string(),
    content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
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

/** Turns CLI stream-json messages into AgentEvents. Unknown messages are skipped. */
export class ClaudeNormalizer {
  private messageId: string | null = null;
  private startedSessionId: string | null = null;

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
      return content.flatMap((block) =>
        block.type === 'text' && block.text
          ? [{ type: 'assistant_text' as const, messageId: id, text: block.text }]
          : [],
      );
    }

    const result = resultMessage.safeParse(message);
    if (result.success) {
      const { is_error: isError, result: text, subtype } = result.data;
      return [
        isError
          ? { type: 'turn_finished', outcome: 'error', message: text ?? subtype }
          : { type: 'turn_finished', outcome: 'success' },
      ];
    }

    return [];
  }
}
