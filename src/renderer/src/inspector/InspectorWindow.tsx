import { Check, Circle, CircleDot } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { AgentCapabilities } from '../../../shared/agent/capabilities';
import type { AgentTask, ContextUsage } from '../../../shared/agent/events';
import type { ClaudeInstall } from '../../../shared/ipc';
import { isCompacting } from '../../../shared/agent/transcript';
import { commands } from '../commands';
import { Markdown } from '../session/Markdown';
import { useLayout } from '../store/layout';
import { useAgentState } from '../store/agent';
import { useSessions } from '../store/session';
import { Button, SectionLabel } from '../ui';
import { formatCost, formatTokens } from './format';
import styles from './InspectorWindow.module.css';
import { LimitsSection } from './LimitsSection';
import { InstructionList, MemorySection } from './MemorySection';

function ContextBar({ usage }: { usage: ContextUsage }) {
  const { t } = useTranslation();
  const parts = usage.categories.map((item) =>
    t('inspector.barPart', {
      name: t(`inspector.category.${item.id}`),
      percent: Math.round((item.tokens / usage.maxTokens) * 100),
    }),
  );
  const label = t('inspector.barLabel', { percent: usage.percent, parts: parts.join(', ') });
  const segments =
    usage.categories.length > 0
      ? usage.categories
      : [{ id: 'system' as const, tokens: usage.usedTokens }];

  return (
    <div className={styles.bar} role="img" aria-label={label}>
      {segments.map((item) => (
        <span
          key={item.id}
          data-category={item.id}
          style={{ width: `${(item.tokens / usage.maxTokens) * 100}%` }}
        />
      ))}
    </div>
  );
}

function ContextDetails({ usage }: { usage: ContextUsage }) {
  const { t, i18n } = useTranslation();
  return (
    <ul className={styles.details}>
      {usage.categories.map((item) => (
        <li key={item.id}>
          <span className={styles.swatch} data-category={item.id} aria-hidden />
          <span className={styles.grow}>{t(`inspector.category.${item.id}`)}</span>
          <span className={styles.muted}>{formatTokens(item.tokens, i18n.language)}</span>
        </li>
      ))}
    </ul>
  );
}

interface ContextSectionProps {
  sessionId: string;
  usage: ContextUsage | null;
  costUsd: number | null;
  canCompact: boolean;
  compacting: boolean;
  showBreakdown: boolean;
}

function ContextSection({
  sessionId,
  usage,
  costUsd,
  canCompact,
  compacting,
  showBreakdown,
}: ContextSectionProps) {
  const { t, i18n } = useTranslation();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const locale = i18n.language;
  const cost = costUsd === null ? null : formatCost(costUsd, locale);
  const totals = usage
    ? t('inspector.tokens', {
        used: formatTokens(usage.usedTokens, locale),
        max: formatTokens(usage.maxTokens, locale),
      })
    : null;
  const summary = [totals, cost].filter(Boolean).join(' · ');
  const hasBreakdown = showBreakdown && usage !== null && usage.categories.length > 0;

  return (
    <section aria-label={t('inspector.context')} className={styles.section}>
      <SectionLabel
        trailing={
          <>
            {usage && <span className={styles.percent}>{usage.percent}%</span>} {summary}
          </>
        }
      >
        {t('inspector.context')}
      </SectionLabel>
      {usage ? (
        <ContextBar usage={usage} />
      ) : (
        <p className={styles.empty}>{t('inspector.contextEmpty')}</p>
      )}
      <div className={styles.actions}>
        {hasBreakdown && (
          <button
            type="button"
            className={styles.link}
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen(!detailsOpen)}
          >
            {t('inspector.whatsInContext')}
          </button>
        )}
        <span className={styles.grow} />
        <Button
          variant="outline"
          size="sm"
          disabled={!canCompact || compacting}
          onClick={() => commands.execute('session.compact', { id: sessionId })}
        >
          {compacting ? t('inspector.compacting') : t('inspector.compact')}
        </Button>
      </div>
      {detailsOpen && usage && hasBreakdown && <ContextDetails usage={usage} />}
    </section>
  );
}

function TaskIcon({ status }: { status: AgentTask['status'] }) {
  if (status === 'completed') return <Check size={12} className={styles.taskDone} aria-hidden />;
  if (status === 'in_progress') {
    return <CircleDot size={12} className={styles.taskActive} aria-hidden />;
  }
  return <Circle size={12} aria-hidden />;
}

function PlanSection({ plan, tasks }: { plan: string | null; tasks: AgentTask[] }) {
  const { t } = useTranslation();
  const done = tasks.filter((task) => task.status === 'completed').length;

  return (
    <section aria-label={t('inspector.plan')} className={styles.section}>
      <SectionLabel
        {...(tasks.length > 0
          ? { trailing: t('inspector.planProgress', { done, total: tasks.length }) }
          : {})}
      >
        {t('inspector.plan')}
      </SectionLabel>
      {tasks.length > 0 && (
        <ul className={styles.tasks}>
          {tasks.map((task) => (
            <li key={task.id} data-status={task.status}>
              <TaskIcon status={task.status} />
              <span>{task.subject}</span>
            </li>
          ))}
        </ul>
      )}
      {plan && (
        <div className={styles.plan}>
          <Markdown text={plan} streaming={false} />
        </div>
      )}
      {!plan && tasks.length === 0 && <p className={styles.empty}>{t('inspector.planEmpty')}</p>}
    </section>
  );
}

/** Without a session the window shows what belongs to the agent itself (D-086). */
function AgentSummary({ showInstructions }: { showInstructions: boolean }) {
  const { t } = useTranslation();
  const [claude, setClaude] = useState<ClaudeInstall | null>(null);
  const globalInstructions = useAgentState((state) => state.globalInstructions);

  useEffect(() => {
    void window.fidget.getClaude().then(setClaude);
  }, []);

  return (
    <>
      <p className={styles.empty}>{t('inspector.noSession')}</p>
      <LimitsSection className={styles.section} />
      <section aria-label={t('inspector.agent')} className={styles.section}>
        <SectionLabel
          {...(claude?.version
            ? { trailing: t('inspector.cliVersion', { version: claude.version }) }
            : {})}
        >
          {t('inspector.agent')}
        </SectionLabel>
        {showInstructions &&
          (globalInstructions.length > 0 ? (
            <InstructionList files={globalInstructions} />
          ) : (
            <p className={styles.empty}>{t('inspector.globalInstructionsEmpty')}</p>
          ))}
      </section>
    </>
  );
}

export function InspectorWindow() {
  const { t } = useTranslation();
  const [capabilities, setCapabilities] = useState<AgentCapabilities | null>(null);
  // A file tab belongs to the session it was opened from, so the window stays on that session.
  const sessionId = useLayout((state) => {
    const active = state.tabs.find((tab) => tab.id === state.activeTabId);
    return active?.kind === 'file' ? state.lastSessionTabId : state.activeTabId;
  });
  // Picked field by field: the stream changes the session on every text delta.
  const session = useSessions(
    useShallow((state) => {
      const current = state.sessions[sessionId];
      if (!current) return null;
      return {
        usage: current.contextUsage,
        costUsd: current.costUsd,
        plan: current.plan,
        tasks: current.tasks,
        instructions: current.instructions,
        memory: current.memory,
        savedMemory: current.savedMemory,
        canCompact: current.items.length > 0 && !current.turnActive,
        compacting: isCompacting(current.items),
      };
    }),
  );

  useEffect(() => {
    void window.fidget.getAgentCapabilities().then(setCapabilities);
  }, []);

  const showPlan = capabilities?.planDocument !== false || capabilities.taskList;
  const showInstructions = capabilities?.instructionFiles !== false;
  const showMemory = capabilities?.memoryEntries !== false;

  return (
    <div className={styles.window}>
      <header className={styles.header}>
        <span className={styles.title}>{t('toolWindow.inspector')}</span>
      </header>
      {session ? (
        <>
          <ContextSection
            sessionId={sessionId}
            usage={session.usage}
            costUsd={session.costUsd}
            canCompact={session.canCompact}
            compacting={session.compacting}
            showBreakdown={capabilities?.contextBreakdown !== false}
          />
          {showPlan && <PlanSection plan={session.plan} tasks={session.tasks} />}
          {(showInstructions || showMemory) && (
            <MemorySection
              sessionId={sessionId}
              instructions={session.instructions}
              memory={session.memory}
              savedMemory={session.savedMemory}
              showInstructions={showInstructions}
              showMemory={showMemory}
              className={styles.section}
            />
          )}
          <LimitsSection className={styles.section} />
        </>
      ) : (
        <AgentSummary showInstructions={showInstructions} />
      )}
    </div>
  );
}
