import type { AgentInfo, AgentSource } from '../../../shared/agent/events';
import { filterSuggestions } from './completion';

const DESCRIPTION_CHARS = 90;

/** The first sentence, cut short: some agent descriptions run for a paragraph. */
export function shortDescription(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const sentence = /^.*?[.!?](\s|$)/.exec(text)?.[0]?.trim() ?? text;
  return sentence.length > DESCRIPTION_CHARS
    ? `${sentence.slice(0, DESCRIPTION_CHARS - 1).trimEnd()}…`
    : sentence;
}

const SOURCE_ORDER: AgentSource[] = ['project', 'user', 'plugin', 'builtin'];

/** The user's own agents first: those are the ones they mean to call. */
export function sortAgents(agents: AgentInfo[]): AgentInfo[] {
  const rank = (agent: AgentInfo) => SOURCE_ORDER.indexOf(agent.source ?? 'builtin');
  return agents.slice().sort((a, b) => rank(a) - rank(b));
}

const MAX_AGENTS = 3;
const MAX_TOTAL = 8;

export interface MentionSuggestions {
  /** Agent names that match; inserted as `@agent-<name>`. */
  agents: AgentInfo[];
  files: string[];
}

/**
 * `@` mentions both agents and files. A few agents first, so files still show
 * while the query is empty; typing narrows both by name.
 */
export function mentionSuggestions(
  agents: AgentInfo[],
  files: string[],
  query: string,
): MentionSuggestions {
  const sorted = sortAgents(agents);
  const names = filterSuggestions(
    sorted.map((agent) => agent.name),
    query.replace(/^agent-/, ''),
  );
  const matched = names
    .slice(0, MAX_AGENTS)
    .flatMap((name) => sorted.filter((agent) => agent.name === name));
  return {
    agents: matched,
    files: filterSuggestions(files, query).slice(0, MAX_TOTAL - matched.length),
  };
}
