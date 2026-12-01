import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TESTED_CLAUDE_VERSION } from '../../../shared/claude-update';
import { runKey } from '../../../shared/environment';
import { useAppSettings } from '../store/appSettings';
import { useClaude } from '../store/claude';
import { isActive, useToolRuns } from '../store/toolRuns';
import { Button, Dialog } from '../ui';
import styles from './SettingsView.module.css';
import { ToolRunCard } from './ToolRunCard';

/**
 * Claude Code's update under its row in the environment section (0.3.8, D-138, D-147). The
 * status bar only says that an update exists; it starts here, after the exact command is shown,
 * and a card shows how it goes (D-149). The row above shows the version.
 */
export function ClaudeDetails() {
  const { t } = useTranslation();
  const install = useClaude((state) => state.install);
  const update = useClaude((state) => state.update);
  const checking = useClaude((state) => state.checking);
  const recheck = useClaude((state) => state.recheck);
  const [confirming, setConfirming] = useState(false);
  /** The version before an update started, to tell whether it changed. */
  const [updatingFrom, setUpdatingFrom] = useState<string | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const focus = useAppSettings((state) => state.focusSection);
  const run = useToolRuns((state) => state.runs[runKey('claude', 'update')]);

  useEffect(() => {
    if (focus !== 'claude') return;
    sectionRef.current?.scrollIntoView({ block: 'start' });
    useAppSettings.setState({ focusSection: null });
  }, [focus]);

  if (install === null) return null;

  const version = update?.version ?? install?.version ?? null;
  const unchanged =
    updatingFrom !== null &&
    run?.phase === 'done' &&
    version === updatingFrom &&
    update?.available === true;

  function start() {
    setConfirming(false);
    setUpdatingFrom(version);
    void useToolRuns.getState().start('claude', 'update');
  }

  return (
    <div ref={sectionRef} className={styles.details}>
      <ul className={styles.rows}>
        {update?.method && (
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('settings.claude.method')}</span>
            <span className={styles.value}>
              {t(`settings.claude.methods.${update.method}`)}
              {update.channel && ` · ${update.channel}`}
            </span>
          </li>
        )}
        <li className={styles.row}>
          <span className={styles.rowLabel}>{t('settings.claude.latest')}</span>
          <span className={styles.value}>
            {update === undefined || checking
              ? t('settings.claude.checking')
              : (update?.latest ?? t('settings.claude.checkFailed'))}
          </span>
        </li>
      </ul>

      {update?.available && update.latest && (
        <p className={styles.notice}>
          {t('settings.claude.available', { version: update.latest })}
        </p>
      )}
      {update && !update.available && update.latest && update.method === 'native' && (
        <p className={styles.note}>{t('settings.claude.native')}</p>
      )}
      {update?.switchCommand && (
        <div className={styles.note}>
          <p>{t('settings.claude.stable')}</p>
          <code className={styles.command}>{update.switchCommand}</code>
        </div>
      )}
      {unchanged && update.latest && (
        <p className={styles.note}>{t('settings.claude.unchanged', { version: update.latest })}</p>
      )}
      {update?.newerThanTested && (
        <p className={styles.note}>
          {t('settings.claude.newerThanTested', { tested: TESTED_CLAUDE_VERSION })}
        </p>
      )}

      {run && <ToolRunCard run={run} name={t('settings.env.tool.claude')} />}

      <div className={styles.actions}>
        {update?.available && !isActive(run) && (
          <Button variant="primary" onClick={() => setConfirming(true)}>
            {t('settings.claude.update')}
          </Button>
        )}
        <Button disabled={checking} onClick={() => void recheck()}>
          {t('settings.claude.recheck')}
        </Button>
      </div>

      <Dialog
        open={confirming}
        title={t('settings.claude.confirmTitle')}
        description={t('settings.claude.confirmBody')}
        onOpenChange={setConfirming}
      >
        <code className={styles.command}>{update?.command}</code>
        {update && update.runningSessions > 0 && (
          <p className={styles.note}>
            {t('settings.claude.runningSessions', { count: update.runningSessions })}
          </p>
        )}
        <div className={styles.actions}>
          <Button variant="primary" onClick={start}>
            {t('settings.claude.update')}
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
