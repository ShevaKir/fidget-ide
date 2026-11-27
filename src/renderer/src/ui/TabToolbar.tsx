import type { ReactNode } from 'react';
import styles from './TabToolbar.module.css';

interface TabToolbarProps {
  /** Names the toolbar for screen readers, such as "main.ts". */
  label: string;
  /** Facts about the content on the left, such as line counts. */
  start?: ReactNode;
  /** Actions on the content on the right. */
  children?: ReactNode;
}

/**
 * The panel under the tabs with what can be done to the open tab (D-128). Where a file
 * lives stays in a line at the bottom of the view.
 */
export function TabToolbar({ label, start, children }: TabToolbarProps) {
  return (
    <div role="toolbar" aria-label={label} className={styles.toolbar}>
      {start && <span className={styles.start}>{start}</span>}
      <span className={styles.end}>{children}</span>
    </div>
  );
}
