import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import type { HookRun, PermissionDecision, PermissionRule } from '../../../shared/agent/events';
import { ruleFor, sessionProblems, type Problem } from '../../../shared/agent/permissions';
import { emptyTranscript } from '../../../shared/agent/transcript';
import { useSessions } from '../store/session';
import { summarizeTool } from '../session/toolSummary';
import { SectionLabel, StatusDot } from '../ui';
import styles from './AgentDetails.module.css';

const RECENT_DECISIONS = 30;
const RECENT_HOOKS = 10;
const SUBAGENT_TOOLS = new Set(['Task', 'Agent']);

function target(tool: string, input: unknown): string {
  return summarizeTool(tool, input).target;
}

/** One line per problem; hook failures of the same hook share a line. */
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

function ProblemLine({ problem, count }: { problem: Problem; count: number }) {
  const { t } = useTranslation();
  let title: string;
  let detail: string | undefined;
  switch (problem.kind) {
    case 'mcp':
      title = t('inspector.problem.mcp', { name: problem.server.name });
      detail = problem.server.error;
      break;
    case 'settings':
      title = t('inspector.problem.settings', { file: problem.error.file });
      detail = problem.error.message;
      break;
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
      detail = rule
        ? t('inspector.reason.ruleNamed', { rule: rule.rule })
        : t(`inspector.reason.${decision.reason}`);
      break;
    }
  }
  return (
    <li className={styles.problem}>
      <span className={styles.problemTitle}>{title}</span>
      {detail && <span className={styles.problemDetail}>{detail}</span>}
    </li>
  );
}

interface SectionProps {
  sessionId: string;
  className?: string;
}

/** Shown at once and with a border: these need the user (spec 4.4). */
export function ProblemsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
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
          <ProblemLine key={index} problem={problem} count={count} />
        ))}
      </ul>
    </section>
  );
}

interface CollapsibleProps {
  title: string;
  summary: string;
  className?: string | undefined;
  children: ReactNode;
}

/** A one-line summary that opens into details (spec 4.4: quiet while things are fine). */
function Collapsible({ title, summary, className, children }: CollapsibleProps) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section aria-label={title} className={className}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <SectionLabel as="span" trailing={summary}>
          <Chevron size={12} aria-hidden className={styles.chevron} />
          {title}
        </SectionLabel>
      </button>
      {open && <div className={styles.body}>{children}</div>}
    </section>
  );
}

function decisionReason(
  t: (key: string, values?: Record<string, unknown>) => string,
  decision: PermissionDecision,
  rule: PermissionRule | null,
): string {
  if (decision.reason === 'user')
    return t(decision.allowed ? 'inspector.reason.userAllowed' : 'inspector.reason.userDenied');
  if (rule) return t('inspector.reason.ruleNamed', { rule: rule.rule });
  if (decision.reason === 'rule' && decision.allowed) return t('inspector.reason.ruleOrSafe');
  return t(`inspector.reason.${decision.reason}`);
}

export function PermissionsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const [rulesOpen, setRulesOpen] = useState(false);
  const { decisions, rules, mode } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId] ?? emptyTranscript;
      return { decisions: session.decisions, rules: session.rules, mode: session.mode };
    }),
  );
  const allowed = decisions.filter((item) => item.allowed).length;
  const blocked = decisions.length - allowed;
  const summary = [
    t(`session.mode.${mode}`),
    t('inspector.permissionsAllowed', { count: allowed }),
    ...(blocked > 0 ? [t('inspector.permissionsBlocked', { count: blocked })] : []),
  ].join(' · ');
  const recent = decisions.slice(-RECENT_DECISIONS).reverse();
  const RulesChevron = rulesOpen ? ChevronDown : ChevronRight;

  return (
    <Collapsible title={t('inspector.permissions')} summary={summary} className={className}>
      {recent.length === 0 ? (
        <p className={styles.empty}>{t('inspector.noDecisions')}</p>
      ) : (
        <ul className={styles.rows} aria-label={t('inspector.decisions')}>
          {recent.map((decision) => (
            <li
              key={decision.toolUseId}
              className={styles.decision}
              data-allowed={decision.allowed}
            >
              <span className={styles.call}>
                <span className={styles.tool}>{decision.tool}</span>{' '}
                {target(decision.tool, decision.input)}
              </span>
              <span className={styles.muted}>
                {decisionReason(t, decision, ruleFor(rules, decision))}
                {decision.sandboxBlocked && ` · ${t('inspector.sandboxBlocked')}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rules && rules.length > 0 && (
        <>
          <button
            type="button"
            className={styles.link}
            aria-expanded={rulesOpen}
            onClick={() => setRulesOpen(!rulesOpen)}
          >
            <RulesChevron size={12} aria-hidden />
            {t('inspector.rules', { count: rules.length })}
          </button>
          {rulesOpen && (
            <ul className={styles.rows} aria-label={t('inspector.rulesList')}>
              {rules.map((rule) => (
                <li key={`${rule.behavior}:${rule.source}:${rule.rule}`} className={styles.rule}>
                  <span className={styles.behavior} data-behavior={rule.behavior}>
                    {t(`inspector.behavior.${rule.behavior}`)}
                  </span>
                  <span className={styles.tool}>{rule.rule}</span>
                  <span className={styles.muted}>{rule.source}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Collapsible>
  );
}

function hookStatus(run: HookRun) {
  if (run.status === 'running') return 'running' as const;
  return run.status === 'error' ? ('error' as const) : ('done' as const);
}

export function ToolsSection({ sessionId, className }: SectionProps) {
  const { t } = useTranslation();
  const transcript = useSessions(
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
  // Element by element: unchanged tool items keep their identity between text deltas.
  const subagents = useSessions(
    useShallow((state) =>
      (state.sessions[sessionId]?.items ?? []).flatMap((item) =>
        item.kind === 'tool' && SUBAGENT_TOOLS.has(item.name) ? [item] : [],
      ),
    ),
  );
  const servers = transcript.mcpServers ?? [];
  const skills = transcript.skills ?? [];
  const hooks = transcript.hookRuns.slice(-RECENT_HOOKS).reverse();
  const connected = servers.filter((server) => server.status === 'connected').length;
  const summary = [
    t('inspector.tools.mcpSummary', { connected, total: servers.length }),
    t('inspector.tools.skillsSummary', { count: skills.length }),
    t('inspector.tools.hooksSummary', { count: transcript.hookRuns.length }),
    t('inspector.tools.subagentsSummary', { count: subagents.length }),
    ...(transcript.sandbox === null
      ? []
      : [t(transcript.sandbox ? 'inspector.tools.sandboxOn' : 'inspector.tools.sandboxOff')]),
  ].join(' · ');

  return (
    <Collapsible title={t('inspector.tools.title')} summary={summary} className={className}>
      <h4 className={styles.subhead}>{t('inspector.tools.mcp')}</h4>
      {servers.length === 0 ? (
        <p className={styles.empty}>{t('inspector.tools.none')}</p>
      ) : (
        <ul className={styles.rows} aria-label={t('inspector.tools.mcp')}>
          {servers.map((server) => (
            <li key={server.name} className={styles.status}>
              <StatusDot
                status={
                  server.status === 'connected'
                    ? 'done'
                    : server.status === 'failed'
                      ? 'error'
                      : 'waiting'
                }
              />
              <span className={styles.tool}>{server.name}</span>
              <span className={styles.muted}>
                {t(`inspector.tools.mcpStatus.${server.status}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h4 className={styles.subhead}>{t('inspector.tools.skills')}</h4>
      <p className={skills.length === 0 ? styles.empty : styles.inline}>
        {skills.length === 0 ? t('inspector.tools.none') : skills.join(', ')}
      </p>
      <h4 className={styles.subhead}>{t('inspector.tools.hooks')}</h4>
      {hooks.length === 0 ? (
        <p className={styles.empty}>{t('inspector.tools.none')}</p>
      ) : (
        <ul className={styles.rows} aria-label={t('inspector.tools.hooks')}>
          {hooks.map((run) => (
            <li key={run.id} className={styles.status}>
              <StatusDot status={hookStatus(run)} />
              <span className={styles.tool}>{run.name}</span>
              {run.exitCode !== undefined && run.exitCode !== 0 && (
                <span className={styles.muted}>
                  {t('inspector.tools.exitCode', { code: run.exitCode })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <h4 className={styles.subhead}>{t('inspector.tools.subagents')}</h4>
      {subagents.length === 0 ? (
        <p className={styles.empty}>{t('inspector.tools.none')}</p>
      ) : (
        <ul className={styles.rows} aria-label={t('inspector.tools.subagents')}>
          {subagents.map((item) => (
            <li key={item.id} className={styles.status}>
              <StatusDot
                status={item.output === null ? 'running' : item.isError ? 'error' : 'done'}
              />
              <span>{target(item.name, item.input)}</span>
            </li>
          ))}
        </ul>
      )}
      {transcript.sandbox !== null && (
        <>
          <h4 className={styles.subhead}>{t('inspector.tools.sandbox')}</h4>
          <p className={styles.inline}>
            {t(
              transcript.sandbox
                ? 'inspector.tools.sandboxOnLong'
                : 'inspector.tools.sandboxOffLong',
            )}
          </p>
        </>
      )}
    </Collapsible>
  );
}
