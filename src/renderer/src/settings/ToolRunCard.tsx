import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runKey, type ToolRun, type ToolRunPhase } from '../../../shared/environment';
import { TerminalView } from '../terminal/TerminalView';
import { isActive, useToolRuns } from '../store/toolRuns';
import { Button, Input, StatusDot, type Status } from '../ui';
import styles from './ToolRunCard.module.css';

const dotOf: Record<ToolRunPhase, Status> = {
  running: 'running',
  waiting: 'waiting',
  done: 'done',
  failed: 'error',
  stopped: 'error',
};

/**
 * An install, a sign-in or an update under its tool's row (D-149): what goes on and what it
 * needs from the user. The terminal it runs in stays folded in the details, and opens on its
 * own when only typing there can answer, or when the command failed.
 */
export function ToolRunCard({ run, name }: { run: ToolRun; name: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState('');
  const active = isActive(run);
  const typing = run.wait === 'password' || run.wait === 'input';
  const opened = useRef<string | null>(null);

  // Once per reason: the user may fold the details again.
  const reason = typing ? `wait:${run.wait}` : run.phase === 'failed' ? 'failed' : null;
  useEffect(() => {
    if (reason && opened.current !== reason) {
      opened.current = reason;
      setOpen(true);
    }
  }, [reason]);

  const status =
    run.phase === 'failed'
      ? t('settings.run.failed', { code: run.exitCode ?? '?' })
      : t(`settings.run.phase.${run.phase}`);

  return (
    <section
      className={styles.card}
      data-phase={run.phase}
      aria-label={t(`settings.run.title.${run.kind}`, { tool: name })}
    >
      <div className={styles.head}>
        <StatusDot status={dotOf[run.phase]} />
        <span className={styles.title}>{t(`settings.run.title.${run.kind}`, { tool: name })}</span>
        <span className={styles.status} role="status">
          {status}
        </span>
        <span className={styles.spacer} />
        {active ? (
          <Button size="sm" variant="ghost" onClick={() => window.fidget.stopToolRun(run.id)}>
            {t('settings.run.stop')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => useToolRuns.getState().dismiss(runKey(run.tool, run.kind))}
          >
            {t('common.close')}
          </Button>
        )}
      </div>

      <code className={styles.command}>{run.command}</code>
      {/* The card says the same as the prompt of a sign-in in plain words. */}
      {run.lastLine && run.wait !== 'browser' && <p className={styles.line}>{run.lastLine}</p>}

      {active && run.deviceCode && (
        <div className={styles.answer}>
          <p className={styles.notice}>{t('settings.run.deviceCode')}</p>
          <div className={styles.answerRow}>
            <code className={styles.code}>{run.deviceCode}</code>
            <Button
              size="sm"
              onClick={() => {
                window.fidget.copyToolRunCode(run.id);
                setCopied(true);
              }}
            >
              {copied ? t('settings.run.copied') : t('settings.run.copy')}
            </Button>
            {run.wait === 'deviceCode' && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => window.fidget.continueToolRun(run.id)}
              >
                {t('settings.run.openGitHub')}
              </Button>
            )}
          </div>
        </div>
      )}
      {active && run.url && !run.deviceCode && (
        <div className={styles.answer}>
          <p className={styles.notice}>{t('settings.run.browser')}</p>
          <div className={styles.answerRow}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void window.fidget.openToolRunUrl(run.id)}
            >
              {t('settings.run.openPage')}
            </Button>
          </div>
          {run.wait === 'browser' && (
            <form
              className={styles.answerRow}
              onSubmit={(event) => {
                event.preventDefault();
                if (!code.trim()) return;
                window.fidget.answerToolRun(run.id, code.trim());
                setCode('');
              }}
            >
              <Input
                className={styles.codeInput}
                aria-label={t('settings.run.pageCode')}
                placeholder={t('settings.run.pageCode')}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
              <Button size="sm" type="submit" disabled={!code.trim()}>
                {t('settings.run.send')}
              </Button>
            </form>
          )}
        </div>
      )}
      {typing && <p className={styles.notice}>{t(`settings.run.wait.${run.wait}`)}</p>}

      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
        {t('settings.run.details')}
      </button>
      {/* Mounted while folded: the terminal keeps its output and the program keeps running. */}
      <div className={styles.terminal} data-open={open}>
        <TerminalView id={run.id} active={open} />
      </div>
    </section>
  );
}
