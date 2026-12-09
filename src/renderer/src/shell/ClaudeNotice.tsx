import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useClaude } from '../store/claude';
import { useEnvironment } from '../store/environment';
import { Button } from '../ui';
import styles from './ClaudeNotice.module.css';

export type ClaudeReadiness = 'unknown' | 'missing' | 'signedOut' | 'ready';

/**
 * Whether sessions can start: the CLI is there and signed in (spec 4.15). A sign-in that could
 * not be read counts as ready, as in Launcher's setup (D-149).
 */
export function useClaudeReadiness(): ClaudeReadiness {
  const install = useClaude((state) => state.install);
  const signedIn = useEnvironment(
    (state) => state.state?.tools.find((tool) => tool.id === 'claude')?.signedIn,
  );
  if (install === undefined) return 'unknown';
  if (install === null) return 'missing';
  return signedIn === false ? 'signedOut' : 'ready';
}

/**
 * Above the tabs of a project window: Claude Code is missing or signed out, so no session can
 * answer. The fix lives in the environment section; this only points there (D-157).
 */
export function ClaudeNotice() {
  const { t } = useTranslation();
  const readiness = useClaudeReadiness();
  const checkingClaude = useClaude((state) => state.checking);
  const checkingEnvironment = useEnvironment((state) => state.checking);

  useEffect(() => {
    if (!useEnvironment.getState().state) void useEnvironment.getState().refresh();
  }, []);

  if (readiness !== 'missing' && readiness !== 'signedOut') return null;
  const missing = readiness === 'missing';

  function recheck() {
    void useClaude.getState().recheck();
    void useEnvironment.getState().refresh();
  }

  return (
    <div
      className={`${styles.notice} ${missing ? styles.error : styles.waiting}`}
      role="alert"
      aria-label={t(missing ? 'claudeNotice.missingTitle' : 'claudeNotice.signedOutTitle')}
    >
      <div className={styles.text}>
        <strong>{t(missing ? 'claudeNotice.missingTitle' : 'claudeNotice.signedOutTitle')}</strong>
        <span>{t(missing ? 'claudeNotice.missingBody' : 'claudeNotice.signedOutBody')}</span>
      </div>
      <Button
        variant="primary"
        size="sm"
        onClick={() => commands.execute('settings.open', { section: 'claude' })}
      >
        {t(missing ? 'claudeNotice.install' : 'claudeNotice.signIn')}
      </Button>
      <Button size="sm" disabled={checkingClaude || checkingEnvironment} onClick={recheck}>
        {t('claudeNotice.recheck')}
      </Button>
    </div>
  );
}
