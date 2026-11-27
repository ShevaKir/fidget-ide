import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { currentLimit, LIMIT_WARNING_PERCENT } from '../../../shared/agent/limits';
import { spendToday } from '../../../shared/agent/spend';
import { useAgentState, useMinuteClock } from '../store/agent';
import { SectionLabel } from '../ui';
import { formatAgo, formatCost, formatResetTime } from './format';
import styles from './LimitsSection.module.css';

/** Subscription limits: agent-wide, so shown with or without a session (D-086). */
export function LimitsSection({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const now = useMinuteClock();
  const { limits, updatedAt, spend } = useAgentState(
    useShallow((state) => ({
      limits: state.limits,
      updatedAt: state.limitsUpdatedAt,
      spend: state.spend,
    })),
  );
  const today = spendToday(spend, new Date(now));
  const locale = i18n.language;
  const ago = updatedAt ? formatAgo(updatedAt, now, locale) : null;
  const updated = updatedAt
    ? ago
      ? t('inspector.limitsUpdated', { when: ago })
      : t('inspector.limitsJustNow')
    : null;

  return (
    <section aria-label={t('inspector.limits')} className={className}>
      <SectionLabel {...(updated ? { trailing: updated } : {})}>
        {t('inspector.limits')}
      </SectionLabel>
      {limits.length === 0 ? (
        <p className={styles.empty}>{t('inspector.limitsEmpty')}</p>
      ) : (
        <ul className={styles.list}>
          {limits.map((stored) => {
            const window = currentLimit(stored, now);
            const name = t(`inspector.limitWindow.${window.id}`);
            const warning = window.percent >= LIMIT_WARNING_PERCENT;
            return (
              <li key={window.id} className={styles.row} data-warning={warning || undefined}>
                <span className={styles.name}>{name}</span>
                <span
                  className={styles.bar}
                  role="img"
                  aria-label={t('inspector.limitLabel', { name, percent: window.percent })}
                >
                  <span style={{ width: `${window.percent}%` }} />
                </span>
                <span className={styles.percent}>{window.percent}%</span>
                <span className={styles.reset}>
                  {window.resetsAt &&
                    t('inspector.limitResets', {
                      time: formatResetTime(window.resetsAt, now, locale),
                    })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {today > 0 && (
        <p className={styles.spend} title={t('inspector.spendHint')}>
          {t('inspector.spendToday', { cost: formatCost(today, i18n.language) })}
        </p>
      )}
    </section>
  );
}
