import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { IconButton, Tooltip } from '../ui';
import styles from './CopyButton.module.css';

/** How long the check mark stays after a copy. */
export const COPIED_MS = 1500;

/** Copies a whole answer as the agent wrote it, Markdown and all. */
export function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const label = t(copied ? 'session.copied' : 'session.copyAnswer');
  return (
    <Tooltip content={label}>
      <IconButton
        aria-label={label}
        className={styles.button}
        onClick={() => {
          void commands.executeAsync('text.copy', { text }).then(() => setCopied(true));
        }}
      >
        {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      </IconButton>
    </Tooltip>
  );
}
