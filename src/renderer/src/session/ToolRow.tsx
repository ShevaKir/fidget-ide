import { Check, Circle, X } from 'lucide-react';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ToolItem } from '../../../shared/agent/transcript';
import { summarizeTool } from './toolSummary';
import styles from './ToolRow.module.css';

const MAX_OUTPUT_CHARS = 20_000;
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

/** Null for ordinary tools; the type, possibly empty, for a subagent call. */
function subagentTypeOf(item: ToolItem): string | null {
  if (!SUBAGENT_TOOLS.has(item.name)) return null;
  const type = (item.input as { subagent_type?: unknown } | null)?.subagent_type;
  return typeof type === 'string' ? type : '';
}

function formatInput(input: unknown): string {
  return JSON.stringify(input, null, 2);
}

interface ToolRowProps {
  item: ToolItem;
  /** The agent is stopped on a permission request for this call. */
  waiting: boolean;
}

function Mark({ item, waiting }: ToolRowProps) {
  if (waiting) return <Circle size={9} className={styles.waiting} aria-hidden />;
  if (item.output === null) return <Circle size={9} className={styles.running} aria-hidden />;
  if (item.isError) return <X size={12} className={styles.failed} aria-hidden />;
  return <Check size={12} className={styles.ok} aria-hidden />;
}

/** A subagent's calls, folded to the latest one while it works (spec 4.20). */
function SubagentCalls({ calls, running }: { calls: ToolItem[]; running: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const shown = open ? calls : running ? calls.slice(-1) : [];
  return (
    <div className={styles.children}>
      <button
        type="button"
        className={styles.childrenToggle}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('session.subagentCalls', { count: calls.length })}
      </button>
      {shown.length > 0 && (
        <ul className={styles.childList} aria-label={t('session.subagentCallsLabel')}>
          {shown.map((call) => (
            <li key={call.id}>
              <ToolRow item={call} waiting={false} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const ToolRow = memo(function ToolRow({ item, waiting }: ToolRowProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const { target, added, removed } = summarizeTool(item.name, item.input);
  const agentType = subagentTypeOf(item);
  const output = item.output ?? '';
  const truncated = output.length > MAX_OUTPUT_CHARS;
  const count = new Intl.NumberFormat(i18n.language).format(MAX_OUTPUT_CHARS);

  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.summary}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Mark item={item} waiting={waiting} />
        {agentType === null ? (
          <span>{item.name}</span>
        ) : (
          <>
            <span>{t('session.subagent')}</span>
            {agentType && <span className={styles.agentType}>{agentType}</span>}
          </>
        )}
        <span className={styles.target}>{target}</span>
        {added !== undefined && <span className={styles.added}>+{added}</span>}
        {removed !== undefined && <span className={styles.removed}>−{removed}</span>}
        {waiting && <span className={styles.waitingText}>{t('status.waiting')}</span>}
        {item.output === null && !waiting && (
          <span className={styles.status}>{t('session.running')}</span>
        )}
      </button>
      {item.children && item.children.length > 0 && (
        <SubagentCalls calls={item.children} running={item.output === null} />
      )}
      {open && (
        <div className={styles.details}>
          <span className={styles.label}>{t('session.input')}</span>
          <pre>{formatInput(item.input)}</pre>
          {item.output !== null && (
            <>
              <span className={styles.label}>{t('session.output')}</span>
              <pre>{output.slice(0, MAX_OUTPUT_CHARS)}</pre>
              {truncated && (
                <span className={styles.label}>{t('session.truncated', { count })}</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
});
