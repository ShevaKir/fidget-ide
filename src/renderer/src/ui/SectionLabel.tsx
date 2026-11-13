import type { ReactNode } from 'react';
import styles from './SectionLabel.module.css';

interface SectionLabelProps {
  children: ReactNode;
  trailing?: ReactNode;
  /** `span` inside a button, where a `div` is not allowed. */
  as?: 'div' | 'span';
}

export function SectionLabel({ children, trailing, as: Tag = 'div' }: SectionLabelProps) {
  return (
    <Tag className={styles.row}>
      <span className={styles.label}>{children}</span>
      {trailing !== undefined && <span className={styles.trailing}>{trailing}</span>}
    </Tag>
  );
}
