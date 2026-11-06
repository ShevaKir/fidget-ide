import styles from './StatusDot.module.css';

export type Status = 'running' | 'waiting' | 'done' | 'error';

interface StatusDotProps {
  status: Status;
  /** Text alternative. Omit when the status is already written next to the dot. */
  label?: string;
}

export function StatusDot({ status, label }: StatusDotProps) {
  return (
    <span
      className={`${styles.dot} ${styles[status]}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
