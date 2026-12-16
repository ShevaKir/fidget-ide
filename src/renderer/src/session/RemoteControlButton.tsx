import { Copy, ExternalLink, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useSessions } from '../store/session';
import { Button, IconButton, StatusDot, Tooltip, type Status } from '../ui';
import styles from './RemoteControlButton.module.css';

const DOT: Record<string, Status> = {
  connecting: 'waiting',
  connected: 'running',
  failed: 'error',
};

/**
 * Remote Control in the session's toolbar (D-165): on, the session can be driven from
 * claude.ai or the Claude app; the link opens it there. Off is the plain button.
 */
export function RemoteControlButton({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const remote = useSessions((state) => state.sessions[sessionId]?.remote);
  if (!remote) return null;
  const on = remote.status === 'connecting' || remote.status === 'connected';
  const dot = DOT[remote.status];
  const hint =
    remote.status === 'failed'
      ? t('session.remote.failed', { error: remote.error ?? '' })
      : t(`session.remote.${remote.status}`);

  return (
    <span className={styles.group}>
      <Tooltip content={hint}>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={on}
          className={on ? styles.on : undefined}
          onClick={() => commands.execute('session.remoteControl', { id: sessionId, enabled: !on })}
        >
          {dot ? <StatusDot status={dot} /> : <Smartphone size={12} aria-hidden />}
          {t('session.remote.label')}
        </Button>
      </Tooltip>
      {on && remote.url && (
        <>
          <Tooltip content={t('session.remote.open')}>
            <IconButton
              aria-label={t('session.remote.open')}
              className={styles.icon}
              onClick={() => commands.execute('link.open', { url: remote.url ?? '' })}
            >
              <ExternalLink size={13} aria-hidden />
            </IconButton>
          </Tooltip>
          <Tooltip content={t('session.remote.copy')}>
            <IconButton
              aria-label={t('session.remote.copy')}
              className={styles.icon}
              onClick={() => commands.execute('text.copy', { text: remote.url ?? '' })}
            >
              <Copy size={13} aria-hidden />
            </IconButton>
          </Tooltip>
        </>
      )}
    </span>
  );
}
