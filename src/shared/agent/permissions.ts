import type {
  HookRun,
  McpServer,
  PermissionDecision,
  PermissionRule,
  SettingsProblem,
} from './events';
import type { Transcript } from './transcript';

function field(input: unknown, name: string): string {
  if (typeof input !== 'object' || input === null) return '';
  const value = (input as Record<string, unknown>)[name];
  return typeof value === 'string' ? value : '';
}

/** `*` matches anything; the rest is literal. */
function wildcard(pattern: string, text: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*');
  return new RegExp(`^${escaped}$`, 's').test(text);
}

/** What a rule's parentheses are compared with for this tool. */
function subject(tool: string, input: unknown): string {
  if (tool === 'Bash') return field(input, 'command');
  return (
    field(input, 'file_path') ||
    field(input, 'path') ||
    field(input, 'url') ||
    field(input, 'pattern')
  );
}

/**
 * Whether a rule such as `Bash(rm:*)`, `Bash(npm test)` or `Read` covers this call.
 * Path rules use globs that this check reads loosely: a miss only hides the rule's text.
 */
export function ruleMatches(rule: string, tool: string, input: unknown): boolean {
  const parsed = /^([^(]+)(?:\((.*)\))?$/s.exec(rule.trim());
  if (!parsed || parsed[1] !== tool) return false;
  const spec = parsed[2];
  if (spec === undefined || spec === '' || spec === '*') return true;
  const text = subject(tool, input);
  if (spec.endsWith(':*')) return text.startsWith(spec.slice(0, -2));
  return wildcard(spec, text);
}

/** The rule behind a decision, if the CLI's list has one that fits. */
export function ruleFor(
  rules: PermissionRule[] | null,
  decision: PermissionDecision,
): PermissionRule | null {
  if (!rules || decision.reason !== 'rule') return null;
  const behavior = decision.allowed ? 'allow' : 'deny';
  return (
    rules.find(
      (rule) => rule.behavior === behavior && ruleMatches(rule.rule, decision.tool, decision.input),
    ) ?? null
  );
}

export type Problem =
  | { kind: 'mcp'; server: McpServer }
  | { kind: 'settings'; error: SettingsProblem }
  | { kind: 'hook'; run: HookRun }
  | { kind: 'blocked'; decision: PermissionDecision; rule: PermissionRule | null };

/** What needs attention: shown at once, not inside a collapsed section (spec 4.4). */
export type ProblemSources = Pick<
  Transcript,
  'mcpServers' | 'settingsErrors' | 'hookRuns' | 'decisions' | 'rules'
>;

export function sessionProblems(transcript: ProblemSources): Problem[] {
  const mcp = (transcript.mcpServers ?? [])
    .filter((server) => server.status === 'failed')
    .map((server): Problem => ({ kind: 'mcp', server }));
  const settings = transcript.settingsErrors.map((error): Problem => ({ kind: 'settings', error }));
  const hooks = transcript.hookRuns
    .filter((run) => run.status === 'error')
    .map((run): Problem => ({ kind: 'hook', run }));
  const blocked = transcript.decisions
    .filter((decision) => !decision.allowed && decision.reason !== 'user')
    .map((decision): Problem => ({
      kind: 'blocked',
      decision,
      rule: ruleFor(transcript.rules, decision),
    }));
  return [...mcp, ...settings, ...hooks, ...blocked];
}

/** Names a problem the user can hide. A new block or hook failure has a new id, so it shows again. */
export function problemKey(problem: Problem): string {
  switch (problem.kind) {
    case 'mcp':
      return `mcp:${problem.server.name}`;
    case 'settings':
      return `settings:${problem.error.file}:${problem.error.message}`;
    case 'hook':
      return `hook:${problem.run.id}`;
    case 'blocked':
      return `blocked:${problem.decision.toolUseId}`;
  }
}

/** Problems the user has not closed. */
export function openProblems(
  transcript: ProblemSources & { dismissedProblems: string[] },
): Problem[] {
  return sessionProblems(transcript).filter(
    (problem) => !transcript.dismissedProblems.includes(problemKey(problem)),
  );
}

/** Same tool, same answer: twenty approved writes read as one line with a count. */
export function groupDecisions(decisions: PermissionDecision[]): PermissionDecision[][] {
  const groups = new Map<string, { items: PermissionDecision[]; last: number }>();
  decisions.forEach((decision, index) => {
    const key = `${decision.tool}|${String(decision.allowed)}|${decision.reason}`;
    const group = groups.get(key) ?? { items: [], last: index };
    group.items.push(decision);
    group.last = index;
    groups.set(key, group);
  });
  // Newest group first, by its latest decision.
  return [...groups.values()].sort((a, b) => b.last - a.last).map((group) => group.items);
}
