import { Square } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSessions } from '../store/session';
import { Button } from '../ui';
import styles from './PromptBox.module.css';
import { SessionControls } from './SessionControls';

interface PromptBoxProps {
  sessionId: string;
  busy: boolean;
  onSend(text: string): void;
  onStop(): void;
}

export function PromptBox({ sessionId, busy, onSend, onStop }: PromptBoxProps) {
  const { t } = useTranslation();
  const text = useSessions((state) => state.sessions[sessionId]?.draft ?? '');
  const setDraft = useSessions((state) => state.setDraft);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') event.currentTarget.blur();
    // isComposing keeps Enter from sending while an IME is active.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const trimmed = text.trim();
    if (busy || !trimmed) return;
    onSend(trimmed);
    setDraft(sessionId, '');
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.box}>
        <textarea
          className={styles.input}
          rows={2}
          value={text}
          aria-label={t('session.promptLabel')}
          placeholder={t('session.promptPlaceholder')}
          onChange={(event) => setDraft(sessionId, event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className={styles.toolbar}>
          <SessionControls sessionId={sessionId} />
          {busy && (
            <Button variant="danger" size="sm" onClick={onStop}>
              <Square size={12} aria-hidden />
              {t('session.stop')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
