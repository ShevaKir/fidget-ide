import type { ReactNode } from 'react';
import styles from './Pill.module.css';

interface PillProps {
  tone?: 'neutral' | 'running' | 'waiting' | 'error';
  children: ReactNode;
}

export function Pill({ tone = 'neutral', children }: PillProps) {
  return <span className={`${styles.pill} ${styles[tone]}`}>{children}</span>;
}
