import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { PermissionDecision, PermissionRule } from '../../../shared/agent/events';
import { groupDecisions, ruleFor } from '../../../shared/agent/permissions';
import { emptyTranscript } from '../../../shared/agent/transcript';
import { useSessions } from '../store/session';
import { decisionTarget, reasonText } from './decisionText';
import styles from './DecisionsView.module.css';

function Group({ group, rules }: { group: PermissionDecision[]; rules: PermissionRule[] | null }) {
  const { t } = useTranslation();
  const latest = group.at(-1);
  if (!latest) return null;
  const Mark = latest.allowed ? Check : X;
  const heading = t('inspector.decisionCount', {
    reason: reasonText(t, latest, null),
    count: group.length,
  });
  return (
    <section className={styles.group} data-allowed={latest.allowed} aria-label={latest.tool}>
      <h3 className={styles.heading}>
        <Mark size={12} aria-hidden className={styles.mark} />
        <span className={styles.tool}>{latest.tool}</span>
        <span className={styles.reason}>{heading}</span>
      </h3>
      <ul className={styles.calls}>
        {group
          .slice()
          .reverse()
          .map((decision) => {
            const rule = decision.reason === 'rule' ? ruleFor(rules, decision) : null;
            return (
              <li key={decision.toolUseId} className={styles.call}>
                <span className={styles.target}>
                  {decisionTarget(decision.tool, decision.input)}
                </span>
                {rule && <span className={styles.reason}>{reasonText(t, decision, rule)}</span>}
                {decision.sandboxBlocked && (
                  <span className={styles.reason}>{t('inspector.sandboxBlocked')}</span>
                )}
              </li>
            );
          })}
      </ul>
    </section>
  );
}

/** Every permission decision of one session, grouped like the overview but listed in full. */
export function DecisionsView({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const { decisions, rules, title } = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId];
      return {
        decisions: (session ?? emptyTranscript).decisions,
        rules: (session ?? emptyTranscript).rules,
        title: session?.title ?? null,
      };
    }),
  );
  return (
    <div className={styles.view}>
      <header>
        <h2 className={styles.title}>{t('decisions.title')}</h2>
        {title && <p className={styles.session}>{title}</p>}
      </header>
      {decisions.length === 0 ? (
        <p className={styles.empty}>{t('inspector.noDecisions')}</p>
      ) : (
        groupDecisions(decisions).map((group) => (
          <Group key={group[0]?.toolUseId} group={group} rules={rules} />
        ))
      )}
    </div>
  );
}
