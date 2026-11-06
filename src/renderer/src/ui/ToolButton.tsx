import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import styles from './ToolButton.module.css';

/** Floating capsule that groups the tool buttons of one window side. */
export function ToolCapsule({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className={styles.capsule}>
      {children}
    </nav>
  );
}

interface ToolButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  indicator?: 'waiting' | 'error';
  badge?: number;
}

/** Opens a tool window. Buttons inside windows use IconButton. */
export function ToolButton({
  icon: Icon,
  label,
  pressed,
  indicator,
  badge,
  type = 'button',
  ...props
}: ToolButtonProps) {
  return (
    <button type={type} className={styles.button} aria-pressed={pressed ?? false} {...props}>
      <span className={styles.icon}>
        <Icon size={18} aria-hidden />
        {indicator && <span className={`${styles.indicator} ${styles[indicator]}`} />}
        {badge !== undefined && <span className={styles.badge}>{badge}</span>}
      </span>
      <span className={styles.label}>{label}</span>
    </button>
  );
}
