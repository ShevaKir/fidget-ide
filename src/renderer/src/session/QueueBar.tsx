import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSessions } from '../store/session';
import styles from './QueueBar.module.css';

const NO_QUEUE: string[] = [];

export function QueueBar({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const queue = useSessions((state) => state.sessions[sessionId]?.queue ?? NO_QUEUE);
  const editQueued = useSessions((state) => state.editQueued);
  const removeQueued = useSessions((state) => state.removeQueued);

  if (queue.length === 0) return null;
  return (
    <div className={styles.queue} role="list" aria-label={t('session.queueLabel')}>
      <span className={styles.label}>{t('session.queueLabel')}</span>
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
            className={styles.remove}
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
