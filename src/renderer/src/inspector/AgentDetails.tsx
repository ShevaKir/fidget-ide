import { Check, ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type {
  AgentInfo,
  AgentSource,
  HookConfig,
  SkillInfo,
  SkillSource,
  HookRun,
  McpAction,
  McpServer,
  PermissionDecision,
  PermissionRule,
  RuleBehavior,
  RuleChange,
  RuleScope,
} from '../../../shared/agent/events';
import {
  groupDecisions,
  ruleFor,
  sessionProblems,
  type Problem,
} from '../../../shared/agent/permissions';
import { scopeForSource } from '../../../shared/agent/rule-scopes';
import { emptyTranscript } from '../../../shared/agent/transcript';
import { commands } from '../commands';
import { shortDescription } from '../session/agents';
import { summarizeTool } from '../session/toolSummary';
import { useSessions } from '../store/session';
import { formatTokens } from './format';
import { Button, IconButton, Input, SectionLabel, Segmented, Switch } from '../ui';
import styles from './AgentDetails.module.css';

/** Decisions that explain something; the rest only add to a counter. */
const NOTABLE_GROUPS = 6;
const SKILL_TOOL = 'Skill';
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

type Translate = (key: string, values?: Record<string, unknown>) => string;

interface SectionProps {
  sessionId: string;
  className?: string;
}

function target(tool: string, input: unknown): string {
  return summarizeTool(tool, input).target;
}

/** `plugin:context7:context7` reads as `context7`. */
function shortName(name: string): string {
  return name.split(':').at(-1) || name;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function openFile(path: string) {
  commands.execute('file.open', { path });
}

/** Runs an MCP action and keeps its error next to the server. */
function useMcpAction(sessionId: string) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ server: string; text: string } | null>(null);
  async function run(server: string, action: McpAction) {
    setBusy(server);
    setError(null);
    try {
      await commands.executeAsync('mcp.action', { id: sessionId, server, action });
    } catch (failure) {
      setError({ server, text: errorText(failure) });
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run };
}

/** One line per problem; failures of the same hook share a line. */
function groupHooks(problems: Problem[]): { problem: Problem; count: number }[] {
  const groups: { problem: Problem; count: number }[] = [];
  for (const problem of problems) {
    const same =
      problem.kind === 'hook'
        ? groups.find(
            (group) => group.problem.kind === 'hook' && group.problem.run.name === problem.run.name,
          )
        : undefined;
    if (same) {
      same.count += 1;
      same.problem = problem;
    } else {
      groups.push({ problem, count: 1 });
    }
  }
  return groups;
}

function reasonText(t: Translate, decision: PermissionDecision, rule: PermissionRule | null) {
  if (decision.reason === 'user') {
    return t(decision.allowed ? 'inspector.reason.userAllowed' : 'inspector.reason.userDenied');
  }
  if (rule) return t('inspector.reason.ruleNamed', { rule: rule.rule });
  if (decision.reason === 'rule' && decision.allowed) return t('inspector.reason.ruleOrSafe');
  return t(`inspector.reason.${decision.reason}`);
}

interface ProblemLineProps {
  problem: Problem;
  count: number;
  mcp: ReturnType<typeof useMcpAction>;
}

function ProblemLine({ problem, count, mcp }: ProblemLineProps) {
  const { t } = useTranslation();
  let title: string;
  let detail: string | undefined;
  let actions: ReactNode = null;
  switch (problem.kind) {
    case 'mcp': {
      const { name } = problem.server;
      title = t('inspector.problem.mcp', { name: shortName(name) });
      detail = mcp.error?.server === name ? mcp.error.text : problem.server.error;
      actions = (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={mcp.busy === name}
            onClick={() => void mcp.run(name, 'reconnect')}
          >
            {t('inspector.mcp.reconnect')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={mcp.busy === name}
            onClick={() => void mcp.run(name, 'disable')}
          >
            {t('inspector.mcp.disable')}
          </Button>
        </>
      );
      break;
    }
    case 'settings': {
      const { file, message } = problem.error;
      title = t('inspector.problem.settings', { file });
      detail = message;
      if (file) {
        actions = (
          <Button variant="outline" size="sm" onClick={() => openFile(file)}>
            {t('inspector.openSettings')}
          </Button>
        );
      }
      break;
    }
    case 'hook':
      title = t('inspector.problem.hook', { name: problem.run.name, count });
      detail = problem.run.message;
      break;
    case 'blocked': {
      const { decision, rule } = problem;
      title = t('inspector.problem.blocked', {
        tool: decision.tool,
        target: target(decision.tool, decision.input),
      });
      detail = reasonText(t, decision, rule);
      const file = rule?.file;
      if (file) {
        actions = (
          <Button variant="outline" size="sm" onClick={() => openFile(file)}>
            {t('inspector.openRule')}
          </Button>
        );
      }
      break;
    }
  }
  return (
    <li className={styles.problem}>
      <span className={styles.problemTitle}>{title}</span>
      {detail && <span className={styles.problemDetail}>{detail}</span>}
      {actions && <span className={styles.problemActions}>{actions}</span>}
    </li>
  );
}

/** Shown at once and with a border: these need the user (spec 4.4). */
export function ProblemsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const mcp = useMcpAction(sessionId);
  const sources = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return {
        mcpServers: session.mcpServers,
        settingsErrors: session.settingsErrors,
        hookRuns: session.hookRuns,
        decisions: session.decisions,
        rules: session.rules,
      };
    }),
  );
  const problems = sessionProblems(sources);
  if (problems.length === 0) return null;
  return (
    <section aria-label={t('inspector.problems')} className={className}>
      <ul className={styles.problems}>
        {groupHooks(problems).map(({ problem, count }, index) => (
          <ProblemLine key={index} problem={problem} count={count} mcp={mcp} />
        ))}
      </ul>
    </section>
  );
}

/** Answers and auto mode explain something; blocks already sit in Problems. */
function isNotable(decision: PermissionDecision): boolean {
  return decision.reason === 'user' || decision.reason === 'classifier';
}

/** A block by a rule or hook is a problem; the user's own denial is not. */
function isProblem(decision: PermissionDecision): boolean {
  return !decision.allowed && decision.reason !== 'user';
}

interface DecisionRowProps {
  decision: PermissionDecision;
  rule: PermissionRule | null;
}

function DecisionRow({ decision, rule }: DecisionRowProps) {
  const { t } = useTranslation();
  const Mark = decision.allowed ? Check : X;
  return (
    <li className={styles.decision} data-allowed={decision.allowed}>
      <Mark size={12} aria-hidden className={styles.mark} />
      <span className={styles.decisionText}>
        <span className={styles.call}>
          <span className={styles.tool}>{decision.tool}</span>{' '}
          {target(decision.tool, decision.input)}
        </span>
        <span className={styles.muted}>
          {reasonText(t, decision, rule)}
          {decision.sandboxBlocked && ` · ${t('inspector.sandboxBlocked')}`}
        </span>
      </span>
    </li>
  );
}

function DecisionGroup({
  group,
  rules,
}: {
  group: PermissionDecision[];
  rules: PermissionRule[] | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const latest = group.at(-1);
  if (!latest) return null;
  if (group.length === 1) return <DecisionRow decision={latest} rule={ruleFor(rules, latest)} />;
  const Mark = latest.allowed ? Check : X;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className={styles.decision} data-allowed={latest.allowed}>
      <Mark size={12} aria-hidden className={styles.mark} />
      <span className={styles.decisionText}>
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className={styles.tool}>{latest.tool}</span>
          <span className={styles.muted}>
            {t('inspector.decisionCount', {
              reason: reasonText(t, latest, null),
              count: group.length,
            })}
          </span>
          <Chevron size={12} aria-hidden />
        </button>
        {open && (
          <ul className={styles.targets}>
            {group
              .slice()
              .reverse()
              .map((decision) => (
                <li key={decision.toolUseId} className={styles.call}>
                  {target(decision.tool, decision.input)}
                </li>
              ))}
          </ul>
        )}
      </span>
    </li>
  );
}

/** Where a rule comes from, in words: the level it was saved at, or what else set it. */
function ruleSourceKey(source: string): string {
  const scope = scopeForSource(source);
  if (scope) return `inspector.ruleSource.${scope}`;
  if (source === 'flagSettings') return 'inspector.ruleSource.flag';
  if (source === 'policySettings') return 'inspector.ruleSource.policy';
  return 'inspector.ruleSource.session';
}

const behaviors = ['allow', 'ask', 'deny'] as const;
const scopes = ['local', 'project', 'user'] as const;

function useRuleChange(sessionId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(change: RuleChange): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await commands.executeAsync('permissions.changeRule', { id: sessionId, change });
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** A rule saved in a settings file at the chosen level (0.3.6b, D-133). */
function AddRuleForm({ sessionId, onDone }: { sessionId: string; onDone(): void }) {
  const { t } = useTranslation();
  const [behavior, setBehavior] = useState<RuleBehavior>('allow');
  const [scope, setScope] = useState<RuleScope>('local');
  const [rule, setRule] = useState('');
  const change = useRuleChange(sessionId);

  async function submit() {
    const text = rule.trim();
    if (!text || change.busy) return;
    if (await change.run({ action: 'add', behavior, rule: text, scope })) {
      setRule('');
      onDone();
    }
  }

  return (
    <form
      className={styles.ruleForm}
      aria-label={t('inspector.addRule')}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Segmented<RuleBehavior>
        label={t('inspector.ruleBehavior')}
        value={behavior}
        options={behaviors.map((item) => ({
          value: item,
          label: t(`inspector.behavior.${item}`),
        }))}
        onChange={setBehavior}
      />
      <Input
        className={styles.ruleInput}
        aria-label={t('inspector.ruleText')}
        placeholder={t('inspector.rulePlaceholder')}
        spellCheck={false}
        value={rule}
        onChange={(event) => setRule(event.target.value)}
      />
      <Segmented<RuleScope>
        label={t('inspector.ruleScope')}
        value={scope}
        options={scopes.map((item) => ({
          value: item,
          label: t(`inspector.ruleSource.${item}`),
        }))}
        onChange={setScope}
      />
      <p className={styles.muted}>{t(`inspector.ruleScopeHint.${scope}`)}</p>
      {change.error && <p className={styles.itemError}>{change.error}</p>}
      <div className={styles.ruleFormActions}>
        <Button variant="ghost" size="sm" type="button" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" size="sm" type="submit" disabled={!rule.trim() || change.busy}>
          {t('inspector.addRuleSubmit')}
        </Button>
      </div>
    </form>
  );
}

function RuleList({ rules, sessionId }: { rules: PermissionRule[]; sessionId: string }) {
  const { t } = useTranslation();
  const change = useRuleChange(sessionId);
  if (rules.length === 0) return <p className={styles.empty}>{t('inspector.noRules')}</p>;
  return (
    <ul className={styles.rows} aria-label={t('inspector.rulesList')}>
      {change.error && <li className={styles.itemError}>{change.error}</li>}
      {rules.map((rule) => {
        const scope = scopeForSource(rule.source);
        return (
          <li key={`${rule.behavior}:${rule.source}:${rule.rule}`} className={styles.rule}>
            <span className={styles.behavior} data-behavior={rule.behavior}>
              {t(`inspector.behavior.${rule.behavior}`)}
            </span>
            {rule.file ? (
              <button
                type="button"
                className={styles.ruleLink}
                title={rule.file}
                onClick={() => openFile(rule.file ?? '')}
              >
                {rule.rule}
              </button>
            ) : (
              <span className={styles.tool}>{rule.rule}</span>
            )}
            <span className={styles.ruleSource}>{t(ruleSourceKey(rule.source))}</span>
            {scope && (
              <IconButton
                className={styles.ruleRemove}
                aria-label={t('inspector.removeRule', { rule: rule.rule })}
                disabled={change.busy}
                onClick={() =>
                  void change.run({
                    action: 'remove',
                    behavior: rule.behavior,
                    rule: rule.rule,
                    scope,
                  })
                }
              >
                <X size={12} aria-hidden />
              </IconButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PermissionsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const [routineOpen, setRoutineOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { decisions, rules, mode } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return { decisions: session.decisions, rules: session.rules, mode: session.mode };
    }),
  );
  const notable = groupDecisions(decisions.filter(isNotable)).slice(0, NOTABLE_GROUPS);
  const routine = decisions.filter((decision) => !isNotable(decision) && !isProblem(decision));
  const Chevron = routineOpen ? ChevronDown : ChevronRight;

  return (
    <section aria-label={t('inspector.permissions')} className={className}>
      <SectionLabel trailing={t(`session.mode.${mode}`)}>{t('inspector.permissions')}</SectionLabel>
      {decisions.length === 0 && <p className={styles.empty}>{t('inspector.noDecisions')}</p>}
      {notable.length > 0 && (
        <ul className={styles.rows} aria-label={t('inspector.decisions')}>
          {notable.map((group) => (
            <DecisionGroup key={group[0]?.toolUseId} group={group} rules={rules} />
          ))}
        </ul>
      )}
      {(routine.length > 0 || rules !== null) && (
        <button
          type="button"
          className={styles.link}
          aria-expanded={routineOpen}
          onClick={() => setRoutineOpen(!routineOpen)}
        >
          {t('inspector.routine', { count: routine.length, rules: rules?.length ?? 0 })}
          <Chevron size={12} aria-hidden />
        </button>
      )}
      {routineOpen && (
        <>
          {routine.length > 0 && (
            <ul className={styles.rows} aria-label={t('inspector.routineList')}>
              {routine
                .slice()
                .reverse()
                .map((decision) => (
                  <DecisionRow
                    key={decision.toolUseId}
                    decision={decision}
                    rule={ruleFor(rules, decision)}
                  />
                ))}
            </ul>
          )}
          {rules !== null && <RuleList rules={rules} sessionId={sessionId} />}
          {rules !== null &&
            (adding ? (
              <AddRuleForm sessionId={sessionId} onDone={() => setAdding(false)} />
            ) : (
              <button type="button" className={styles.link} onClick={() => setAdding(true)}>
                <Plus size={12} aria-hidden />
                {t('inspector.addRule')}
              </button>
            ))}
        </>
      )}
    </section>
  );
}

function McpRow({ server, sessionId }: { server: McpServer; sessionId: string }) {
  const { t } = useTranslation();
  const mcp = useMcpAction(sessionId);
  const enabled = server.status !== 'disabled';
  const busy = mcp.busy === server.name;
  return (
    <li className={styles.mcpRow}>
      <Switch
        checked={enabled}
        label={t('inspector.mcp.switch', { name: shortName(server.name) })}
        disabled={busy}
        onChange={(on) => void mcp.run(server.name, on ? 'enable' : 'disable')}
      />
      <span className={styles.name} data-status={server.status} title={server.name}>
        {shortName(server.name)}
      </span>
      <span className={styles.muted}>{t(`inspector.mcp.status.${server.status}`)}</span>
      {server.status === 'failed' && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void mcp.run(server.name, 'reconnect')}
        >
          {t('inspector.mcp.reconnect')}
        </Button>
      )}
      {mcp.error && <span className={styles.itemError}>{mcp.error.text}</span>}
    </li>
  );
}

function subagentType(input: unknown): string {
  const type = (input as { subagent_type?: unknown } | null)?.subagent_type;
  return typeof type === 'string' ? type : '';
}

const SOURCE_ORDER: AgentSource[] = ['project', 'user', 'plugin', 'builtin'];

/**
 * Project and global agents are the user's own and open by default; plugin agents fold by
 * plugin and built-in ones into one group.
 */
function groupAgents(
  agents: AgentInfo[],
): { key: string; source: AgentSource; plugin?: string; agents: AgentInfo[] }[] {
  const groups = new Map<
    string,
    { key: string; source: AgentSource; plugin?: string; agents: AgentInfo[] }
  >();
  for (const agent of agents) {
    const source = agent.source ?? (agent.name.includes(':') ? 'plugin' : 'builtin');
    const plugin = source === 'plugin' ? agent.name.split(':')[0] : undefined;
    const key = plugin ? `plugin:${plugin}` : source;
    const group = groups.get(key) ?? { key, source, ...(plugin ? { plugin } : {}), agents: [] };
    group.agents.push(agent);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source),
  );
}

function AgentRow({ agent, sessionId }: { agent: AgentInfo; sessionId: string }) {
  const { t } = useTranslation();
  return (
    <CatalogRow
      file={agent.file}
      title={agent.description}
      head={
        <>
          <span className={styles.name}>{shortName(agent.name)}</span>
          {agent.model && <span className={styles.muted}>{agent.model}</span>}
        </>
      }
      description={shortDescription(agent.description)}
      action={
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            commands.execute('prompt.mentionAgent', { id: sessionId, name: agent.name })
          }
        >
          {t('inspector.tools.mention')}
        </Button>
      }
    />
  );
}

const SKILL_SOURCES: SkillSource[] = ['project', 'user', 'synced', 'plugin', 'builtin'];

/** Plugin skills fold by plugin, the rest by where they come from. */
function groupSkills(
  skills: SkillInfo[],
): { key: string; source: SkillSource; plugin?: string; skills: SkillInfo[] }[] {
  const groups = new Map<
    string,
    { key: string; source: SkillSource; plugin?: string; skills: SkillInfo[] }
  >();
  for (const skill of skills) {
    const source = skill.source ?? 'builtin';
    const plugin =
      source === 'plugin' && skill.name.includes(':') ? skill.name.split(':')[0] : undefined;
    const key = plugin ? `plugin:${plugin}` : source;
    const group = groups.get(key) ?? { key, source, ...(plugin ? { plugin } : {}), skills: [] };
    group.skills.push(skill);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => SKILL_SOURCES.indexOf(a.source) - SKILL_SOURCES.indexOf(b.source),
  );
}

function SkillRow({
  skill,
  used,
  sessionId,
}: {
  skill: SkillInfo;
  used: boolean;
  sessionId: string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <CatalogRow
      file={skill.file}
      title={skill.description}
      head={
        <>
          <span className={skill.enabled === false ? styles.faintName : styles.name}>
            {shortName(skill.name)}
          </span>
          {skill.tokens !== undefined && (
            <span className={styles.muted}>
              {t('inspector.tokenCount', { tokens: formatTokens(skill.tokens, i18n.language) })}
            </span>
          )}
          {used && <span className={styles.muted}>{t('inspector.tools.used')}</span>}
          {skill.enabled === false && (
            <span className={styles.muted}>{t('inspector.tools.off')}</span>
          )}
        </>
      }
      description={shortDescription(skill.description)}
      action={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => commands.execute('prompt.useSkill', { id: sessionId, name: skill.name })}
        >
          {t('inspector.tools.mention')}
        </Button>
      }
    />
  );
}

/** A run is named `PreToolUse:Bash` or `SessionStart:startup`; a hook is set on the event. */
function runsOf(hook: HookConfig, runs: HookRun[]): HookRun[] {
  return runs.filter((run) => run.name === hook.event || run.name.startsWith(`${hook.event}:`));
}

function HookRow({ hook, runs }: { hook: HookConfig; runs: HookRun[] }) {
  const { t } = useTranslation();
  const mine = runsOf(hook, runs);
  const failed = mine.at(-1)?.status === 'error';
  const where = hook.plugin
    ? t('inspector.tools.hookPlugin', { plugin: hook.plugin })
    : t(`inspector.tools.hookSource.${hook.source}`);
  return (
    <CatalogRow
      file={hook.file}
      title={hook.command}
      head={
        <>
          <span className={failed ? styles.failedName : styles.name}>
            {hook.matcher ? `${hook.event} · ${hook.matcher}` : hook.event}
          </span>
          <span className={styles.muted}>
            {where}
            {mine.length > 0 && ` · ${t('inspector.tools.times', { count: mine.length })}`}
            {failed && ` · ${t('inspector.tools.lastFailed')}`}
          </span>
        </>
      }
      description={hook.command}
    />
  );
}

/** A folded group inside a list, such as one plugin's agents. */
function Group({
  label,
  count,
  startOpen,
  children,
}: {
  label: string;
  count: number;
  startOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron size={12} aria-hidden />
        {label} · {count}
      </button>
      {open && <ul className={styles.items}>{children}</ul>}
    </li>
  );
}

/** The whole row opens the file when there is one, like a memory entry. */
function CatalogRow({
  file,
  title,
  head,
  description,
  action,
}: {
  file?: string | undefined;
  title?: string | undefined;
  head: ReactNode;
  description?: string | undefined;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  const body = (
    <>
      <span className={styles.agentHead}>{head}</span>
      {description && <span className={styles.description}>{description}</span>}
    </>
  );
  return (
    <li className={styles.agent}>
      {file ? (
        <button
          type="button"
          className={styles.agentBody}
          title={t('inspector.openFile', { path: file })}
          onClick={() => openFile(file)}
        >
          {body}
        </button>
      ) : (
        <span className={styles.agentBody} title={title}>
          {body}
        </span>
      )}
      {action}
    </li>
  );
}

interface ExpandableProps {
  label: string;
  /** Nothing to open: the label is plain text. */
  empty: boolean;
  listLabel: string;
  children: ReactNode;
}

/** A count that opens into its list, like the memory entries. */
function Expandable({ label, empty, listLabel, children }: ExpandableProps) {
  const [open, setOpen] = useState(false);
  if (empty) return <p className={styles.plain}>{label}</p>;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron size={12} aria-hidden />
        {label}
      </button>
      {open && (
        <ul className={styles.items} aria-label={listLabel}>
          {children}
        </ul>
      )}
    </div>
  );
}

/** `UserPromptSubmit ×4`: what ran and how often, with the last outcome. */
function hookSummary(runs: HookRun[]): { name: string; count: number; failed: boolean }[] {
  const groups = new Map<string, { name: string; count: number; failed: boolean }>();
  for (const run of runs) {
    const group = groups.get(run.name) ?? { name: run.name, count: 0, failed: false };
    group.count += 1;
    group.failed = run.status === 'error';
    groups.set(run.name, group);
  }
  return [...groups.values()];
}

export function ToolsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const { mcpServers, skills, hooks, agents, hookRuns, sandbox } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return {
        mcpServers: session.mcpServers,
        skills: session.skills,
        hooks: session.hooks,
        agents: session.agents,
        hookRuns: session.hookRuns,
        sandbox: session.sandbox,
      };
    }),
  );
  // Element by element: unchanged items keep their identity between text deltas.
  const calls = useSessions(
    useShallow((state) =>
      (state.sessions[sessionId]?.items ?? []).flatMap((item) =>
        item.kind === 'tool' && (item.name === SKILL_TOOL || SUBAGENT_TOOLS.has(item.name))
          ? [item]
          : [],
      ),
    ),
  );
  const usedSkills = new Set(
    calls
      .filter((item) => item.name === SKILL_TOOL)
      .map((item) => {
        const input = item.input as { skill?: unknown } | null;
        return typeof input?.skill === 'string' ? input.skill : target(item.name, item.input);
      }),
  );
  const subagents = calls.filter((item) => SUBAGENT_TOOLS.has(item.name));
  const agentGroups = groupAgents(agents ?? []);
  const servers = mcpServers ?? [];
  const connected = servers.filter((server) => server.status === 'connected').length;
  // A skill the agent used but the dialog did not list still shows.
  const skillList = [
    ...(skills ?? []),
    ...[...usedSkills]
      .filter((name) => !(skills ?? []).some((skill) => skill.name === name))
      .map((name): SkillInfo => ({ name })),
  ];
  const skillGroups = groupSkills(skillList);
  const hookList = hooks ?? [];

  return (
    <section aria-label={t('inspector.tools.title')} className={className}>
      <SectionLabel>{t('inspector.tools.title')}</SectionLabel>
      <Expandable
        label={t('inspector.tools.mcpCount', { connected, total: servers.length })}
        empty={servers.length === 0}
        listLabel={t('inspector.tools.mcp')}
      >
        {servers.map((server) => (
          <McpRow key={server.name} server={server} sessionId={sessionId} />
        ))}
        <li className={styles.hint}>{t('inspector.mcp.projectWide')}</li>
      </Expandable>
      <Expandable
        label={t('inspector.tools.skillsCount', { count: skillList.length, used: usedSkills.size })}
        empty={skillList.length === 0}
        listLabel={t('inspector.tools.skills')}
      >
        {skillGroups.map((group) => (
          <Group
            key={group.key}
            label={group.plugin ?? t(`inspector.tools.skillSource.${group.source}`)}
            count={group.skills.length}
            startOpen={group.source === 'project' || group.source === 'user'}
          >
            {group.skills.map((skill) => (
              <SkillRow
                key={skill.name}
                skill={skill}
                used={usedSkills.has(skill.name)}
                sessionId={sessionId}
              />
            ))}
          </Group>
        ))}
        <li className={styles.hint}>{t('inspector.tools.skillsHint')}</li>
      </Expandable>
      <Expandable
        label={t('inspector.tools.hooksCount', {
          count: hookList.length,
          runs: hookRuns.length,
        })}
        empty={hookList.length === 0 && hookRuns.length === 0}
        listLabel={t('inspector.tools.hooks')}
      >
        {hookList.length > 0
          ? hookList.map((hook, index) => <HookRow key={index} hook={hook} runs={hookRuns} />)
          : hookSummary(hookRuns).map((hook) => (
              <li key={hook.name} className={styles.item} data-failed={hook.failed || undefined}>
                <span className={styles.name}>{hook.name}</span>
                <span className={styles.muted}>
                  {t('inspector.tools.times', { count: hook.count })}
                  {hook.failed && ` · ${t('inspector.tools.lastFailed')}`}
                </span>
              </li>
            ))}
        <li className={styles.hint}>{t('inspector.tools.hooksHint')}</li>
      </Expandable>
      <Expandable
        label={t('inspector.tools.subagentsCount', {
          count: Math.max(agents?.length ?? 0, subagents.length),
          used: subagents.length,
        })}
        empty={subagents.length === 0 && (agents?.length ?? 0) === 0}
        listLabel={t('inspector.tools.subagents')}
      >
        {subagents.length > 0 && <li className={styles.subhead}>{t('inspector.tools.started')}</li>}
        {subagents.map((item) => (
          <li key={item.id} className={styles.item}>
            <span className={styles.plainName}>{target(item.name, item.input)}</span>
            <span className={styles.muted}>
              {subagentType(item.input)} ·{' '}
              {t(
                item.output === null
                  ? 'inspector.tools.running'
                  : item.isError
                    ? 'inspector.tools.failed'
                    : 'inspector.tools.done',
              )}
            </span>
          </li>
        ))}
        {(agents?.length ?? 0) > 0 && (
          <li className={styles.subhead}>{t('inspector.tools.available')}</li>
        )}
        {agentGroups.map((group) => (
          <Group
            key={group.key}
            label={group.plugin ?? t(`inspector.tools.agentSource.${group.source}`)}
            count={group.agents.length}
            startOpen={group.source === 'project' || group.source === 'user'}
          >
            {group.agents.map((agent) => (
              <AgentRow key={agent.name} agent={agent} sessionId={sessionId} />
            ))}
          </Group>
        ))}
        {(agents?.length ?? 0) > 0 && (
          <li className={styles.hint}>{t('inspector.tools.agentsHint')}</li>
        )}
      </Expandable>
      {sandbox !== null && (
        <p className={styles.plain}>
          {t(sandbox ? 'inspector.tools.sandboxOn' : 'inspector.tools.sandboxOff')}
        </p>
      )}
    </section>
  );
}
