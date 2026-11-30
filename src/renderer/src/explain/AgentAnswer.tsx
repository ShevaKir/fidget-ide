import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Markdown } from '../session/Markdown';
import { IconButton, Tooltip } from '../ui';
import styles from './AgentAnswer.module.css';

/**
 * An answer to a button that only explains (D-142): a one-shot question outside any session,
 * shown where the button is, until the view closes.
 */
export type Answer =
  | { state: 'idle' }
  | { state: 'asking' }
  | { state: 'answered'; text: string }
  | { state: 'failed'; message: string };

export function useAgentAnswer(ask: () => Promise<string>) {
  const [answer, setAnswer] = useState<Answer>({ state: 'idle' });
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  function start() {
    setAnswer({ state: 'asking' });
    ask().then(
      (text) => {
        if (live.current) setAnswer({ state: 'answered', text });
      },
      (error: unknown) => {
        if (!live.current) return;
        const message = error instanceof Error ? error.message : String(error);
        // Electron puts the channel before an error from main; the reason comes after it.
        const reason = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        setAnswer({ state: 'failed', message: reason });
      },
    );
  }
  return { answer, start, clear: () => setAnswer({ state: 'idle' }) };
}

export function AgentAnswer({ answer, onClose }: { answer: Answer; onClose: () => void }) {
  const { t } = useTranslation();
  if (answer.state === 'idle') return null;
  return (
    <section
      className={styles.answer}
      aria-label={t('explain.answer')}
      aria-busy={answer.state === 'asking'}
    >
      <div className={styles.header}>
        <span className={styles.title}>{t('explain.answer')}</span>
        <Tooltip content={t('common.close')}>
          <IconButton aria-label={t('explain.close')} onClick={onClose}>
            <X size={12} aria-hidden />
          </IconButton>
        </Tooltip>
      </div>
      {answer.state === 'asking' && <p className={styles.note}>{t('explain.asking')}</p>}
      {answer.state === 'failed' && (
        <p className={styles.error} role="alert">
          {t('explain.failed', { message: answer.message })}
        </p>
      )}
      {answer.state === 'answered' && (
        <div className={styles.body}>
          <Markdown text={answer.text} streaming={false} />
        </div>
      )}
    </section>
  );
}
