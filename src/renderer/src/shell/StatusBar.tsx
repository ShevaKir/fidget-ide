import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { limitWarning } from '../../../shared/agent/limits';
import { languages } from '../../../shared/i18n';
import type { ClaudeInstall } from '../../../shared/ipc';
import { commands } from '../commands';
import { useAgentState, useMinuteClock } from '../store/agent';
import styles from './StatusBar.module.css';

/** Says nothing about limits until one gets close to running out (D-086). */
function LimitWarning() {
  const { t } = useTranslation();
  const now = useMinuteClock();
  const warning = useAgentState((state) => limitWarning(state.limits, now));
  if (!warning) return null;
  return (
    <button
      type="button"
      className={styles.warning}
      title={t('statusBar.limitWarningHint')}
      onClick={() => commands.execute('toolWindow.show', { side: 'right', id: 'inspector' })}
    >
      {t(`statusBar.limitWarning.${warning.id}`, { percent: warning.percent })}
    </button>
  );
}

interface StatusBarProps {
  /** Project windows only: the launcher has no Agent overview to open. */
  inProject?: boolean;
}

export function StatusBar({ inProject = false }: StatusBarProps) {
  const { t, i18n } = useTranslation();
  const [claude, setClaude] = useState<ClaudeInstall | null | undefined>(undefined);

  useEffect(() => {
    void window.fidget.getClaude().then(setClaude);
  }, []);

  const language = i18n.language;

  return (
    <footer className={styles.bar}>
      <span className={styles.spacer} />
      {import.meta.env.DEV && inProject && (
        <button
          type="button"
          className={styles.link}
          onClick={() => commands.execute('tab.openKit')}
        >
          {t('statusBar.uiKit')}
        </button>
      )}
      {inProject && <LimitWarning />}
      {claude === null && <span>{t('statusBar.claudeMissing')}</span>}
      {/* A project window shows the version in Agent overview; the launcher has no such window. */}
      {claude && !inProject && (
        <span title={claude.path}>
          {claude.version
            ? t('statusBar.claudeFound', { version: claude.version })
            : t('statusBar.claudeUnknownVersion')}
        </span>
      )}
      <span role="group" aria-label={t('common.language')} className={styles.languages}>
        {languages.map((item) => (
          <button
            key={item}
            type="button"
            className={styles.link}
            aria-pressed={language === item}
            onClick={() => commands.execute('language.set', { language: item })}
          >
            {item.toUpperCase()}
          </button>
        ))}
      </span>
    </footer>
  );
}
