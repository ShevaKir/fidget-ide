import type { ComponentProps } from 'react';
import styles from './IconButton.module.css';

interface IconButtonProps extends ComponentProps<'button'> {
  /** Required because the button has no visible text. */
  'aria-label': string;
  pressed?: boolean;
  indicator?: 'waiting' | 'error';
  badge?: number;
}

export function IconButton({
  pressed,
  indicator,
  badge,
  children,
  className,
  type = 'button',
  ...props
}: IconButtonProps) {
  const classes = [styles.button, pressed && styles.pressed, className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} aria-pressed={pressed} {...props}>
      {children}
      {indicator && <span className={`${styles.indicator} ${styles[indicator]}`} />}
      {badge !== undefined && <span className={styles.badge}>{badge}</span>}
    </button>
  );
}
