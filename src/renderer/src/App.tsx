import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Diagnostics } from '../../shared/ipc';
import styles from './App.module.css';
import { Button } from './ui';

const UiKit = import.meta.env.DEV
  ? lazy(() => import('./dev/UiKit').then((module) => ({ default: module.UiKit })))
  : null;

// Temporary diagnostics screen. Stage 0.1.3 replaces it with the app shell.
export function App() {
  const { t } = useTranslation();
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [kitOpen, setKitOpen] = useState(false);

  useEffect(() => {
    void window.fidget.getDiagnostics().then(setDiagnostics);
  }, []);

  if (UiKit && kitOpen) {
    return (
      <Suspense>
        <UiKit />
      </Suspense>
    );
  }

  return (
    <main className={styles.diagnostics}>
      <h1>{t('app.name')}</h1>
      {diagnostics && (
        <dl>
          <dt>{t('diagnostics.electron')}</dt>
          <dd>{diagnostics.electronVersion}</dd>
          <dt>{t('diagnostics.platform')}</dt>
          <dd>{diagnostics.platform}</dd>
          <dt>{t('diagnostics.claude')}</dt>
          <dd>{diagnostics.claudePath ?? t('diagnostics.claudeNotFound')}</dd>
        </dl>
      )}
      {UiKit && <Button onClick={() => setKitOpen(true)}>{t('diagnostics.openKit')}</Button>}
    </main>
  );
}
