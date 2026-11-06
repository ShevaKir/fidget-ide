import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProjectInfo } from '../../../shared/ipc';
import { Button } from '../ui';
import styles from './TrustGate.module.css';

interface TrustGateProps {
  project: ProjectInfo;
  onTrust(): void;
}

/** Claude's print mode skips its own trust dialog, so Fidget must ask first (D-012). */
export function TrustGate({ project, onTrust }: TrustGateProps) {
  const { t } = useTranslation();
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="trust-title">
        <ShieldAlert size={22} className={styles.icon} aria-hidden />
        <h1 id="trust-title">{t('trust.title')}</h1>
        <p className={styles.path}>{project.path}</p>
        <p>{t('trust.body')}</p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={onTrust}>
            {t('trust.accept')}
          </Button>
          <Button variant="ghost" onClick={() => window.fidget.closeWindow()}>
            {t('trust.decline')}
          </Button>
        </div>
      </section>
    </main>
  );
}
