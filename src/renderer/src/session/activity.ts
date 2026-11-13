import { isCompacting, type Transcript } from '../../../shared/agent/transcript';
import { summarizeTool } from './toolSummary';

export type ToolVerb = 'read' | 'edit' | 'run' | 'search' | 'web' | 'agent' | 'other';

export type Activity =
  | { kind: 'waiting' }
  | { kind: 'compacting' }
  | { kind: 'tool'; verb: ToolVerb; tool: string; target: string }
  | { kind: 'writing' }
  | { kind: 'thinking' }
  | { kind: 'background'; count: number };

const verbs: Record<string, ToolVerb> = {
  Read: 'read',
  NotebookRead: 'read',
  Edit: 'edit',
  Write: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'run',
  Grep: 'search',
  Glob: 'search',
  LS: 'search',
  WebFetch: 'web',
  WebSearch: 'web',
  Task: 'agent',
  Agent: 'agent',
};

/** What the agent is doing now, for the line above the prompt; null when it is idle. */
export function currentActivity(transcript: Transcript): Activity | null {
  const { items, turnActive, status, backgroundTasks } = transcript;
  if (!turnActive) {
    return status === 'running' && backgroundTasks > 0
      ? { kind: 'background', count: backgroundTasks }
      : null;
  }
  const waiting = items.some(
    (item) => (item.kind === 'permission' || item.kind === 'question') && item.state === 'pending',
  );
  if (waiting) return { kind: 'waiting' };
  if (isCompacting(items)) return { kind: 'compacting' };

  const last = items.at(-1);
  if (last?.kind === 'tool' && last.output === null) {
    return {
      kind: 'tool',
      verb: verbs[last.name] ?? 'other',
      tool: last.name,
      target: summarizeTool(last.name, last.input).target,
    };
  }
  if (last?.kind === 'assistant') return { kind: 'writing' };
  return { kind: 'thinking' };
}
