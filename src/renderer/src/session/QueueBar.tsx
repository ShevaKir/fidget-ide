import { SendHorizontal, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSessions, type Session } from '../store/session';
import styles from './QueueBar.module.css';

const NO_QUEUE: string[] = [];
const NOTHING_SENT: Session['sentNow'] = [];

export function QueueBar({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const queue = useSessions((state) => state.sessions[sessionId]?.queue ?? NO_QUEUE);
  const sentNow = useSessions((state) => state.sessions[sessionId]?.sentNow ?? NOTHING_SENT);
  const editQueued = useSessions((state) => state.editQueued);
  const removeQueued = useSessions((state) => state.removeQueued);
  const sendQueuedNow = useSessions((state) => state.sendQueuedNow);

  if (queue.length === 0 && sentNow.length === 0) return null;
  return (
    <div className={styles.queue} role="list" aria-label={t('session.queueLabel')}>
      <span className={styles.label}>{t('session.queueLabel')}</span>
      {sentNow.map((item) => (
        <span
          key={item.id}
          role="listitem"
          className={`${styles.chip} ${styles.sent}`}
          title={t('session.queueSent')}
        >
          <span className={styles.text}>{item.text}</span>
        </span>
      ))}
      {queue.map((text, index) => (
        <span key={`${index}-${text}`} role="listitem" className={styles.chip}>
          <button
            type="button"
            className={styles.text}
            title={t('session.queueEdit')}
            onClick={() => editQueued(sessionId, index)}
          >
            {text}
          </button>
          <button
            type="button"
            className={styles.action}
            aria-label={t('session.queueSendNow')}
            title={t('session.queueSendNowHint')}
            onClick={() => sendQueuedNow(sessionId, index)}
          >
            <SendHorizontal size={11} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.action}
            aria-label={t('session.queueRemove')}
            onClick={() => removeQueued(sessionId, index)}
          >
            <X size={11} aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}
