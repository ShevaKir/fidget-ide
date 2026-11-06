import { FolderOpen, Layers, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecentProject } from '../../../shared/ipc';
import { StatusBar } from '../shell/StatusBar';
import { Button, IconButton, SectionLabel } from '../ui';
import styles from './Launcher.module.css';

const DAY_MS = 24 * 60 * 60 * 1000;

function formatLastOpened(timestamp: number, language: string): string {
  const days = Math.round((timestamp - Date.now()) / DAY_MS);
  return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day');
}

export function Launcher() {
  const { t, i18n } = useTranslation();
  const [recents, setRecents] = useState<RecentProject[]>([]);

  const refresh = useCallback(() => {
    void window.fidget.listRecents().then(setRecents);
  }, []);

  useEffect(refresh, [refresh]);

  return (
    <div className={styles.launcher}>
      <main className={styles.main}>
        <header className={styles.header}>
          <Layers size={22} className={styles.logo} aria-hidden />
          <h1>{t('app.name')}</h1>
          <span className={styles.spacer} />
          <Button variant="primary" onClick={() => void window.fidget.openFolderDialog()}>
            <FolderOpen size={14} aria-hidden />
            {t('launcher.openFolder')}
          </Button>
        </header>

        <SectionLabel>{t('launcher.recent')}</SectionLabel>
        {recents.length === 0 && <p className={styles.empty}>{t('launcher.empty')}</p>}
        <ul className={styles.list}>
          {recents.map((recent) => (
            <li key={recent.path} className={styles.row}>
              <button
                type="button"
                className={styles.project}
                disabled={recent.missing}
                onClick={() => void window.fidget.openProject(recent.path)}
              >
                <span className={styles.name}>{recent.name}</span>
                <span className={styles.path}>{recent.path}</span>
              </button>
              <span className={styles.meta}>
                {recent.missing
                  ? t('launcher.missing')
                  : formatLastOpened(recent.lastOpenedAt, i18n.language)}
              </span>
              <IconButton
                aria-label={t('launcher.remove', { name: recent.name })}
                onClick={() => void window.fidget.removeRecent(recent.path).then(refresh)}
              >
                <X size={14} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      </main>
      <StatusBar />
    </div>
  );
}
