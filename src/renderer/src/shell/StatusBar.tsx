import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { languages } from '../../../shared/i18n';
import type { ClaudeInstall } from '../../../shared/ipc';
import { commands } from '../commands';
import styles from './StatusBar.module.css';

export function StatusBar({ showKit = false }: { showKit?: boolean }) {
  const { t, i18n } = useTranslation();
  const [claude, setClaude] = useState<ClaudeInstall | null | undefined>(undefined);

  useEffect(() => {
    void window.fidget.getClaude().then(setClaude);
  }, []);

  const language = i18n.language;

  return (
    <footer className={styles.bar}>
      <span className={styles.spacer} />
      {import.meta.env.DEV && showKit && (
        <button
          type="button"
          className={styles.link}
          onClick={() => commands.execute('tab.openKit')}
        >
          {t('statusBar.uiKit')}
        </button>
      )}
      {claude === null && <span>{t('statusBar.claudeMissing')}</span>}
      {claude && (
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
