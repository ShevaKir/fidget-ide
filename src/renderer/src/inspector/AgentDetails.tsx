import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type {
  HookRun,
  McpAction,
  McpServer,
  PermissionDecision,
  PermissionRule,
} from '../../../shared/agent/events';
import { ruleFor, sessionProblems, type Problem } from '../../../shared/agent/permissions';
import { emptyTranscript } from '../../../shared/agent/transcript';
import { commands } from '../commands';
import { summarizeTool } from '../session/toolSummary';
import { useSessions } from '../store/session';
import { Button, Menu, MenuItem, SectionLabel } from '../ui';
import styles from './AgentDetails.module.css';

/** Decisions that explain something; the rest only add to a counter. */
const NOTABLE_SHOWN = 6;
const SKILL_TOOL = 'Skill';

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

function RuleList({ rules }: { rules: PermissionRule[] }) {
  const { t } = useTranslation();
  return (
    <ul className={styles.rows} aria-label={t('inspector.rulesList')}>
      {rules.map((rule) => (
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
        </li>
      ))}
    </ul>
  );
}

export function PermissionsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const [routineOpen, setRoutineOpen] = useState(false);
  const { decisions, rules, mode } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return { decisions: session.decisions, rules: session.rules, mode: session.mode };
    }),
  );
  const notable = decisions.filter(isNotable).slice(-NOTABLE_SHOWN).reverse();
  const routine = decisions.filter((decision) => !isNotable(decision) && !isProblem(decision));
  const hasRules = rules !== null && rules.length > 0;
  const Chevron = routineOpen ? ChevronDown : ChevronRight;

  return (
    <section aria-label={t('inspector.permissions')} className={className}>
      <SectionLabel trailing={t(`session.mode.${mode}`)}>{t('inspector.permissions')}</SectionLabel>
      {decisions.length === 0 && <p className={styles.empty}>{t('inspector.noDecisions')}</p>}
      {notable.length > 0 && (
        <ul className={styles.rows} aria-label={t('inspector.decisions')}>
          {notable.map((decision) => (
            <DecisionRow
              key={decision.toolUseId}
              decision={decision}
              rule={ruleFor(rules, decision)}
            />
          ))}
        </ul>
      )}
      {(routine.length > 0 || hasRules) && (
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
          {hasRules && <RuleList rules={rules} />}
        </>
      )}
    </section>
  );
}

function McpChip({ server, sessionId }: { server: McpServer; sessionId: string }) {
  const { t } = useTranslation();
  const mcp = useMcpAction(sessionId);
  const disabled = server.status === 'disabled';
  return (
    <Menu
      trigger={
        <button
          type="button"
          className={styles.chip}
          data-status={server.status}
          title={`${server.name} · ${t(`inspector.mcp.status.${server.status}`)}`}
          disabled={mcp.busy === server.name}
        >
          {shortName(server.name)}
        </button>
      }
    >
      {server.status === 'failed' && (
        <MenuItem onSelect={() => void mcp.run(server.name, 'reconnect')}>
          {t('inspector.mcp.reconnect')}
        </MenuItem>
      )}
      <MenuItem
        description={t('inspector.mcp.projectWide')}
        onSelect={() => void mcp.run(server.name, disabled ? 'enable' : 'disable')}
      >
        {t(disabled ? 'inspector.mcp.enable' : 'inspector.mcp.disable')}
      </MenuItem>
    </Menu>
  );
}

/** `UserPromptSubmit ×4 · SessionStart`: what ran, not every run. */
function hookSummary(runs: HookRun[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const run of runs) counts.set(run.name, (counts.get(run.name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count }));
}

export function ToolsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const { mcpServers, skills, hookRuns, sandbox } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return {
        mcpServers: session.mcpServers,
        skills: session.skills,
        hookRuns: session.hookRuns,
        sandbox: session.sandbox,
      };
    }),
  );
  // Element by element: unchanged items keep their identity between text deltas.
  const skillCalls = useSessions(
    useShallow((state) =>
      (state.sessions[sessionId]?.items ?? []).flatMap((item) =>
        item.kind === 'tool' && item.name === SKILL_TOOL ? [item] : [],
      ),
    ),
  );
  const usedSkills = [
    ...new Set(
      skillCalls.map((item) => {
        const input = item.input as { skill?: unknown } | null;
        return typeof input?.skill === 'string' ? input.skill : target(item.name, item.input);
      }),
    ),
  ];
  const servers = mcpServers ?? [];
  const hooks = hookSummary(hookRuns);
  const available = skills?.length ?? 0;

  return (
    <section aria-label={t('inspector.tools.title')} className={className}>
      <SectionLabel>{t('inspector.tools.title')}</SectionLabel>
      <dl className={styles.grid}>
        <dt>{t('inspector.tools.mcp')}</dt>
        <dd>
          {servers.length === 0
            ? t('inspector.tools.none')
            : servers.map((server) => (
                <McpChip key={server.name} server={server} sessionId={sessionId} />
              ))}
        </dd>
        <dt>{t('inspector.tools.skills')}</dt>
        <dd>
          {usedSkills.length > 0
            ? t('inspector.tools.skillsUsed', { names: usedSkills.join(', '), available })
            : t('inspector.tools.skillsAvailable', { count: available })}
        </dd>
        <dt>{t('inspector.tools.hooks')}</dt>
        <dd>
          {hooks.length === 0
            ? t('inspector.tools.none')
            : hooks
                .map(({ name, count }) =>
                  count > 1 ? t('inspector.tools.hookCount', { name, count }) : name,
                )
                .join(' · ')}
        </dd>
        {sandbox !== null && (
          <>
            <dt>{t('inspector.tools.sandbox')}</dt>
            <dd>{t(sandbox ? 'inspector.tools.sandboxOn' : 'inspector.tools.sandboxOff')}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
