import type { ReactNode } from 'react';
import styles from './SectionLabel.module.css';

interface SectionLabelProps {
  children: ReactNode;
  trailing?: ReactNode;
}

export function SectionLabel({ children, trailing }: SectionLabelProps) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{children}</span>
      {trailing !== undefined && <span className={styles.trailing}>{trailing}</span>}
    </div>
  );
}
