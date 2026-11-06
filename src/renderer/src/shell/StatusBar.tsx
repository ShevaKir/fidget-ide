import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { languages } from '../../../shared/i18n';
import type { Diagnostics } from '../../../shared/ipc';
import { commands } from '../commands';
import styles from './StatusBar.module.css';

export function StatusBar() {
  const { t, i18n } = useTranslation();
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);

  useEffect(() => {
    void window.fidget.getDiagnostics().then(setDiagnostics);
  }, []);

  return (
    <footer className={styles.bar}>
      <span className={styles.spacer} />
      {import.meta.env.DEV && (
        <button
          type="button"
          className={styles.link}
          onClick={() => commands.execute('tab.openKit')}
        >
          {t('statusBar.uiKit')}
        </button>
      )}
      {diagnostics && (
        <span title={diagnostics.claudePath ?? undefined}>
          {t(diagnostics.claudePath ? 'statusBar.claudeFound' : 'statusBar.claudeMissing')}
        </span>
      )}
      <span role="group" aria-label={t('common.language')} className={styles.languages}>
        {languages.map((language) => (
          <button
            key={language}
            type="button"
            className={styles.link}
            aria-pressed={i18n.language === language}
            onClick={() => commands.execute('language.set', { language })}
          >
            {language.toUpperCase()}
          </button>
        ))}
      </span>
    </footer>
  );
}
