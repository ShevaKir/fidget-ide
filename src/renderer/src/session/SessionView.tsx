import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../store/session';
import { PromptBox } from './PromptBox';
import styles from './SessionView.module.css';

export function SessionView() {
  const { t } = useTranslation();
  const items = useSession((state) => state.items);
  const status = useSession((state) => state.status);
  const send = useSession((state) => state.send);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [items]);

  return (
    <div className={styles.session}>
      <div className={styles.scroll}>
        <div className={styles.stream} role="log" aria-label={t('session.stream')}>
          {items.length === 0 && <p className={styles.empty}>{t('session.empty')}</p>}
          {items.map((item) => (
            <div key={item.id} className={styles[item.kind]}>
              {item.text}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      </div>
      <PromptBox disabled={status === 'running'} onSend={send} />
    </div>
  );
}
