import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ThinkingRow.module.css';

interface ThinkingRowProps {
  text: string;
  durationMs?: number | undefined;
}

export function ThinkingRow({ text, durationMs }: ThinkingRowProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const title =
    durationMs === undefined
      ? t('session.thinking')
      : t('session.thinkingFor', { seconds: Math.max(1, Math.round(durationMs / 1000)) });

  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.summary}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {title}
      </button>
      {open && <p className={styles.text}>{text || t('session.hidden')}</p>}
    </div>
  );
}
