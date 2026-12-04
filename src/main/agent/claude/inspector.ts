import { z } from 'zod';
import type { AutocompactSource } from '../../../shared/agent/autocompact';
import {
  rateLimitWindowIds,
  type AgentInfo,
  type HookConfig,
  type HookSource,
  type SkillInfo,
  type SkillSource,
  type ContextUsage,
  type McpServer,
  type McpServerStatus,
  type ModelSource,
  type PermissionRule,
  type SettingsProblem,
  type RateLimitWindow,
} from '../../../shared/agent/events';

/** Answer to a `control_request`. The format is internal to the CLI (D-069). */
export const controlAnswer = z.object({
  type: z.literal('control_response'),
  response: z.object({
    subtype: z.string(),
    request_id: z.string(),
    response: z.unknown().optional(),
    error: z.string().optional(),
  }),
});

const contextResponse = z.object({
  categories: z.array(z.object({ id: z.string(), tokens: z.number(), kind: z.string() })),
  totalTokens: z.number(),
  maxTokens: z.number(),
  percentage: z.number(),
  // Since CLI 2.1.334; older versions leave them out (research, claude-cli.md).
  autocompactSource: z.string().optional().catch(undefined),
  autoCompactThreshold: z.number().nullable().optional().catch(undefined),
  isAutoCompactEnabled: z.boolean().optional().catch(undefined),
  messageBreakdown: z
    .object({
      toolCallsByType: z.array(z.object({ name: z.string(), resultTokens: z.number() })).optional(),
    })
    .optional(),
});

const READ_TOOL = 'Read';

/** `--autocompact` lands in the flag settings, so the CLI reports it as `settings`. */
function autocompactSource(raw: string | undefined): AutocompactSource {
  switch (raw) {
    case 'experiment':
      return 'auto';
    case 'settings':
    case 'clientdata':
      return 'custom';
    case 'env':
      return 'environment';
    default:
      return 'model';
  }
}

/** The CLI lists its own categories; the UI shows four. Only `used` ones count (research). */
export function parseContextUsage(raw: unknown): ContextUsage {
  const {
    categories,
    totalTokens,
    maxTokens,
    percentage,
    messageBreakdown,
    autocompactSource: source,
    autoCompactThreshold,
    isAutoCompactEnabled,
  } = contextResponse.parse(raw);
  const used = categories.filter((category) => category.kind === 'used');
  const sum = (ids: string[], include: boolean) =>
    used
      .filter((category) => ids.includes(category.id) === include)
      .reduce((total, category) => total + category.tokens, 0);

  const special = ['memory_files', 'messages'];
  const messages = sum(['messages'], true);
  const read = (messageBreakdown?.toolCallsByType ?? [])
    .filter((tool) => tool.name === READ_TOOL)
    .reduce((total, tool) => total + tool.resultTokens, 0);
  // Read results are part of the conversation, and the two estimates can differ.
  const files = Math.min(read, messages);

  return {
    usedTokens: totalTokens,
    maxTokens,
    percent: percentage,
    categories: [
      { id: 'system', tokens: sum(special, false) },
      { id: 'instructions', tokens: sum(['memory_files'], true) },
      { id: 'files', tokens: files },
      { id: 'conversation', tokens: messages - files },
    ],
    ...(isAutoCompactEnabled !== undefined && {
      autocompact: {
        enabled: isAutoCompactEnabled,
        threshold: isAutoCompactEnabled ? (autoCompactThreshold ?? null) : null,
        source: autocompactSource(source),
      },
    }),
  };
}

const usageLimit = z.object({
  utilization: z.number().nullable().optional(),
  resets_at: z.string().nullable().optional(),
});
const usageResponse = z.object({
  session: z.object({ total_cost_usd: z.number() }),
  rate_limits: z.record(z.string(), usageLimit.nullable()).nullable().optional(),
});

export interface UsageAnswer {
  costUsd: number;
  limits: RateLimitWindow[];
}

/** `get_usage` gives limits in percent, unlike `rate_limit_event`. */
export function parseUsage(raw: unknown): UsageAnswer {
  const { session, rate_limits: limits } = usageResponse.parse(raw);
  const windows = rateLimitWindowIds.flatMap((id): RateLimitWindow[] => {
    const window = limits?.[id];
    if (typeof window?.utilization !== 'number') return [];
    return [{ id, percent: clampPercent(window.utilization), resetsAt: window.resets_at ?? null }];
  });
  return { costUsd: session.total_cost_usd, limits: windows };
}

export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

const planResponse = z.object({ exists: z.boolean(), content: z.string().optional() });

/** Null means the CLI has no plan file; a plan seen earlier in the stream stays. */
export function parsePlan(raw: unknown): string | null {
  const { exists, content } = planResponse.parse(raw);
  return exists && content ? content : null;
}

const settingsSource = z.object({
  source: z.string(),
  settings: z.object({ model: z.string().optional() }).nullable().optional(),
});
const settingsResponse = z.object({
  applied: z.object({ model: z.string().nullable().optional() }).optional(),
  sources: z.array(settingsSource).optional(),
  effective: z
    .object({ sandbox: z.object({ enabled: z.boolean().optional() }).nullable().optional() })
    .optional(),
  errors: z.array(z.object({ file: z.string().optional(), message: z.string() })).optional(),
});

export type SettingsSource = z.infer<typeof settingsSource>;

export interface SettingsAnswer {
  model: string | null;
  sources: SettingsSource[];
  sandbox: boolean | null;
  errors: SettingsProblem[];
}

export function parseSettings(raw: unknown): SettingsAnswer {
  const { applied, sources, effective, errors } = settingsResponse.parse(raw);
  const sandbox = effective?.sandbox?.enabled;
  return {
    model: applied?.model ?? null,
    sources: sources ?? [],
    sandbox: typeof sandbox === 'boolean' ? sandbox : null,
    errors: (errors ?? []).map((error) => ({ file: error.file ?? '', message: error.message })),
  };
}

const SOURCE_KINDS: Record<string, ModelSource> = {
  policySettings: 'managed',
  flagSettings: 'session',
  localSettings: 'project',
  projectSettings: 'project',
  userSettings: 'global',
};

/** Same order as the CLI: `--model`, then the environment, then settings files. */
export function resolveModelSource(
  chosenModel: string | null,
  env: Record<string, string | undefined>,
  sources: SettingsSource[],
): ModelSource {
  if (chosenModel) return 'session';
  if (env['ANTHROPIC_MODEL']) return 'environment';
  // The CLI lists sources from weakest to strongest.
  const winner = sources.findLast((item) => item.settings?.model);
  return winner ? (SOURCE_KINDS[winner.source] ?? 'default') : 'default';
}

/** The two spellings can differ by a suffix, such as `[1m]` in settings. */
function isSameModel(a: string, b: string): boolean {
  return a.startsWith(b) || b.startsWith(a);
}

/** The CLI can answer with another model, for example Sonnet for Haiku in plan mode. */
export function observedModelSource(
  observed: string,
  configured: string,
  configuredSource: ModelSource,
): ModelSource {
  return isSameModel(observed, configured) ? configuredSource : 'automatic';
}

export interface Refresher {
  request(): void;
  cancel(): void;
}

/** Runs at most once per interval, and never loses a request made during a run. */
export function createRefresher(run: () => Promise<void>, intervalMs: number): Refresher {
  let timer: NodeJS.Timeout | undefined;
  let running = false;
  let cancelled = false;

  function request(): void {
    if (timer || cancelled) return;
    timer = setTimeout(() => void fire(), intervalMs);
  }

  async function fire(): Promise<void> {
    timer = undefined;
    if (running) {
      request();
      return;
    }
    running = true;
    try {
      await run();
    } finally {
      running = false;
    }
  }

  return {
    request,
    cancel() {
      cancelled = true;
      clearTimeout(timer);
    },
  };
}

const mcpResponse = z.object({
  mcpServers: z.array(
    z.object({ name: z.string(), status: z.string(), error: z.string().nullable().optional() }),
  ),
});

export function parseMcpStatus(raw: unknown): McpServer[] {
  return mcpResponse.parse(raw).mcpServers.map((server) => ({
    name: server.name,
    status: toMcpStatus(server.status),
    ...(server.error ? { error: server.error } : {}),
  }));
}

const rulesResponse = z.object({
  state: z.object({
    rules: z.array(z.object({ behavior: z.string(), rule: z.string(), source: z.string() })),
  }),
});

export function parsePermissionRules(raw: unknown): PermissionRule[] {
  return rulesResponse
    .parse(raw)
    .state.rules.flatMap((rule): PermissionRule[] =>
      rule.behavior === 'allow' || rule.behavior === 'deny' || rule.behavior === 'ask'
        ? [{ behavior: rule.behavior, rule: rule.rule, source: rule.source }]
        : [],
    );
}

export function toMcpStatus(status: string): McpServerStatus {
  if (status === 'disabled') return 'disabled';
  return status === 'connected' ||
    status === 'failed' ||
    status === 'pending' ||
    status === 'needs-auth'
    ? status
    : 'other';
}

const initializeResponse = z.object({
  agents: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
        model: z.string().optional(),
      }),
    )
    .optional(),
});

/** Only the agents: the same answer holds account details, which are never read. */
export function parseAgents(raw: unknown): AgentInfo[] {
  return (initializeResponse.parse(raw).agents ?? []).map((agent) => ({
    name: agent.name,
    ...(agent.description ? { description: agent.description } : {}),
    ...(agent.model ? { model: agent.model } : {}),
  }));
}

const skillsResponse = z.object({
  skills: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      source: z.string().optional(),
      tokens: z.number().optional(),
      state: z.string().optional(),
    }),
  ),
});

function toSkillSource(source: string | undefined): SkillSource {
  if (!source) return 'builtin';
  if (source === 'plugin') return 'plugin';
  if (source === 'user' || source === 'userSettings') return 'user';
  if (source.startsWith('project')) return 'project';
  if (source.includes('claude.ai')) return 'synced';
  return 'builtin';
}

export function parseSkills(raw: unknown): SkillInfo[] {
  return skillsResponse.parse(raw).skills.map((skill) => ({
    name: skill.name,
    source: toSkillSource(skill.source),
    ...(skill.description ? { description: skill.description } : {}),
    ...(skill.tokens === undefined ? {} : { tokens: skill.tokens }),
    ...(skill.state ? { enabled: skill.state !== 'off' } : {}),
  }));
}

const hooksResponse = z.object({
  hooks: z.array(
    z.object({
      event: z.string(),
      matcher: z.string().optional(),
      source: z.string(),
      pluginName: z.string().optional(),
      displayText: z.string().optional(),
      commandText: z.string().optional(),
    }),
  ),
});

function toHookSource(source: string): HookSource {
  if (source === 'projectSettings') return 'project';
  if (source === 'localSettings') return 'local';
  if (source === 'userSettings') return 'user';
  if (source === 'pluginHook') return 'plugin';
  if (source === 'flagSettings') return 'flags';
  return 'other';
}

/** The CLI's settings source stays in `rawSource` for finding the file. */
export function parseHooks(raw: unknown): (HookConfig & { rawSource: string })[] {
  return hooksResponse.parse(raw).hooks.map((hook) => ({
    event: hook.event,
    matcher: hook.matcher ?? '',
    source: toHookSource(hook.source),
    rawSource: hook.source,
    command: hook.commandText ?? hook.displayText ?? '',
    // `caveman@caveman` reads as `caveman`.
    ...(hook.pluginName ? { plugin: hook.pluginName.split('@')[0] ?? hook.pluginName } : {}),
  }));
}
