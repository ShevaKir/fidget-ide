import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonVariant } from './Button';
import styles from './CopyButton.module.css';
import { IconButton } from './IconButton';
import { Tooltip } from './Tooltip';

/** How long a button says that the copy worked. */
export const COPIED_MS = 2000;

/** True for a moment after `copy` succeeded; a failed copy changes nothing. */
function useCopied(copy: () => Promise<void>): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function run() {
    void copy().then(() => {
      clearTimeout(timer.current);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    });
  }
  return [copied, run];
}

interface CopyButtonProps {
  label: string;
  variant?: ButtonVariant;
  onCopy(): Promise<void>;
}

/** A copy button with text: the text says "Copied" for a moment. */
export function CopyButton({ label, variant, onCopy }: CopyButtonProps) {
  const { t } = useTranslation();
  const [copied, copy] = useCopied(onCopy);
  return (
    <Button size="sm" {...(variant ? { variant } : {})} onClick={copy}>
      {copied ? (
        <Check size={12} aria-hidden className={styles.done} />
      ) : (
        <Copy size={12} aria-hidden />
      )}
      <span className={styles.label}>
        <span data-shown={!copied}>{label}</span>
        <span data-shown={copied}>{t('common.copied')}</span>
      </span>
    </Button>
  );
}

interface CopyIconButtonProps {
  label: string;
  /** Shorter than the label where the place already says what is copied. */
  hint?: string;
  size?: number;
  className?: string | undefined;
  onCopy(): Promise<void>;
}

/** A copy button without text: the icon turns into a check mark for a moment. */
export function CopyIconButton({
  label,
  hint = label,
  size = 13,
  className,
  onCopy,
}: CopyIconButtonProps) {
  const { t } = useTranslation();
  const [copied, copy] = useCopied(onCopy);
  return (
    <Tooltip content={copied ? t('common.copied') : hint}>
      <IconButton
        aria-label={copied ? t('common.copied') : label}
        className={className}
        onClick={copy}
      >
        {copied ? (
          <Check size={size} aria-hidden className={styles.done} />
        ) : (
          <Copy size={size} aria-hidden />
        )}
      </IconButton>
    </Tooltip>
  );
}
