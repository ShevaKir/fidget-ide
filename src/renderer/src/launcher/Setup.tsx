import { useTranslation } from 'react-i18next';
import { requiredReady } from '../../../shared/environment';
import { EnvironmentSection } from '../settings/EnvironmentSection';
import { useEnvironment } from '../store/environment';
import { Button } from '../ui';
import styles from './Launcher.module.css';

/**
 * Launcher's first-run setup (0.4.1, D-149): the rows of the environment section, so a new
 * user gets to a first session without an outside terminal. It can always be skipped.
 */
export function Setup({ onFinish }: { onFinish: () => void }) {
  const { t } = useTranslation();
  const environment = useEnvironment((state) => state.state);
  const ready = environment !== null && requiredReady(environment);

  return (
    <section className={styles.setup} aria-label={t('launcher.setup.title')}>
      <h2 className={styles.setupTitle}>{t('launcher.setup.title')}</h2>
      <p className={styles.setupBody}>
        {ready ? t('launcher.setup.ready') : t('launcher.setup.body')}
      </p>
      <EnvironmentSection setup />
      <div className={styles.setupActions}>
        {ready ? (
          <Button variant="primary" onClick={onFinish}>
            {t('launcher.setup.continue')}
          </Button>
        ) : (
          <Button variant="ghost" onClick={onFinish}>
            {t('launcher.setup.skip')}
          </Button>
        )}
      </div>
    </section>
  );
}
