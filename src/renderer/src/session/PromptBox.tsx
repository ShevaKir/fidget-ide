import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './PromptBox.module.css';

interface PromptBoxProps {
  disabled: boolean;
  onSend(text: string): void;
}

export function PromptBox({ disabled, onSend }: PromptBoxProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // isComposing keeps Enter from sending while an IME is active.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const trimmed = text.trim();
    if (disabled || !trimmed) return;
    onSend(trimmed);
    setText('');
  }

  return (
    <div className={styles.wrap}>
      <textarea
        className={styles.box}
        rows={2}
        value={text}
        aria-label={t('session.promptLabel')}
        placeholder={t('session.promptPlaceholder')}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
