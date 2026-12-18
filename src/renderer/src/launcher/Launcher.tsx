import { FolderOpen, Layers, Timer, Wrench, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { requiredReady } from '../../../shared/environment';
import type { RecentProject, ScratchProject } from '../../../shared/ipc';
import { StatusBar } from '../shell/StatusBar';
import { useAppSettings } from '../store/appSettings';
import { useEnvironment } from '../store/environment';
import { Button, IconButton, Loading, SectionLabel, Tooltip } from '../ui';
import styles from './Launcher.module.css';
import { Setup } from './Setup';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function formatLastOpened(timestamp: number, language: string): string {
  const days = Math.round((timestamp - Date.now()) / DAY_MS);
  return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day');
}

/** Hours while under a day, so "in 23 hours" rather than "tomorrow". */
function formatDeletion(timestamp: number, language: string): string {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const left = Math.max(0, timestamp - Date.now());
  if (left < HOUR_MS) return format.format(Math.max(1, Math.round(left / 60_000)), 'minute');
  return format.format(Math.round(left / HOUR_MS), 'hour');
}

export function Launcher() {
  const { t, i18n } = useTranslation();
  const [recents, setRecents] = useState<RecentProject[]>([]);
  const [scratch, setScratch] = useState<ScratchProject[]>([]);

  const refresh = useCallback(() => {
    void window.fidget.listRecents().then(setRecents);
    void window.fidget.listScratch().then(setScratch);
  }, []);

  useEffect(refresh, [refresh]);

  // The setup shows on first runs until the required tools are ready or the user skips it.
  const dismissed = useAppSettings((state) => state.value?.setupDismissed);
  const environment = useEnvironment((state) => state.state);
  const [setup, setSetup] = useState<boolean | null>(null);

  useEffect(() => {
    if (dismissed === false) void useEnvironment.getState().refresh();
  }, [dismissed]);

  // Decided once, on the first check: the setup then stays until the user leaves it.
  if (setup === null && dismissed === false && environment) {
    setSetup(!requiredReady(environment));
  }

  // Ready from the start: nothing to set up, now or on later runs.
  useEffect(() => {
    if (setup === false && dismissed === false) {
      useAppSettings.getState().update({ setupDismissed: true });
    }
  }, [setup, dismissed]);

  const deciding = setup === null && dismissed !== true;
  const showSetup = setup === true;

  function finish() {
    setSetup(false);
  }

  return (
    <div className={styles.launcher}>
      <main className={styles.main}>
        <header className={styles.header}>
          <Layers size={22} className={styles.logo} aria-hidden />
          <h1>{t('app.name')}</h1>
          <span className={styles.spacer} />
          {!showSetup && !deciding && (
            <Button variant="ghost" onClick={() => setSetup(true)}>
              <Wrench size={14} aria-hidden />
              {t('launcher.environment')}
            </Button>
          )}
          <Tooltip content={t('launcher.newScratchHint')}>
            <Button onClick={() => void window.fidget.newScratch()}>
              <Timer size={14} aria-hidden />
              {t('launcher.newScratch')}
            </Button>
          </Tooltip>
          <Button variant="primary" onClick={() => void window.fidget.openFolderDialog()}>
            <FolderOpen size={14} aria-hidden />
            {t('launcher.openFolder')}
          </Button>
        </header>

        {deciding && <Loading />}
        {showSetup && <Setup onFinish={finish} />}
        {!deciding && !showSetup ? (
          <>
            {scratch.length > 0 && (
              <section className={styles.section}>
                <SectionLabel>{t('launcher.scratch')}</SectionLabel>
                <ul className={styles.list}>
                  {scratch.map((item) => {
                    const name = item.title ?? t('launcher.scratchUntitled');
                    return (
                      <li key={item.path} className={styles.row}>
                        <button
                          type="button"
                          className={styles.project}
                          onClick={() => void window.fidget.openProject(item.path)}
                        >
                          <span className={styles.name}>{name}</span>
                          <span className={styles.path}>{item.path}</span>
                        </button>
                        <span className={styles.meta}>
                          {item.deletesAt === null
                            ? t('launcher.scratchOpen')
                            : t('launcher.scratchDeletes', {
                                when: formatDeletion(item.deletesAt, i18n.language),
                              })}
                        </span>
                        <IconButton
                          aria-label={t('launcher.scratchDelete', { name })}
                          disabled={item.open}
                          onClick={() => void window.fidget.deleteScratch(item.path).then(refresh)}
                        >
                          <X size={14} aria-hidden />
                        </IconButton>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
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
          </>
        ) : null}
      </main>
      <StatusBar
        onOpenClaude={() => {
          useAppSettings.setState({ focusSection: 'claude' });
          setSetup(true);
        }}
      />
    </div>
  );
}
