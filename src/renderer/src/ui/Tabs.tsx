import { X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusDot, type Status } from './StatusDot';
import styles from './Tabs.module.css';
import { Tooltip } from './Tooltip';

/**
 * What the tab holds, by color: `accent` an agent session, `memory` an agent file
 * (instructions, agents, skills), `neutral` a project file, its changes or its diff.
 */
export type TabTone = 'accent' | 'memory' | 'neutral';

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Full text for a label that may be cut off. */
  title?: string;
  /** Name for screen readers when the icon tells the kind, such as "Changes: main.ts". */
  ariaLabel?: string;
  status?: Status;
  /** Shown before the label, such as a file type icon. */
  icon?: ReactNode;
  closable?: boolean;
  /** A temporary tab the next opened file replaces; shown in italics. */
  preview?: boolean;
  /** Colors the active underline and the icon; `accent` when not given. */
  tone?: TabTone;
  /** Lines added and removed, for a tab with changes or a diff. */
  counts?: { added: number; removed: number };
}

interface TabsProps {
  items: TabItem[];
  activeId: string;
  label: string;
  onSelect(id: string): void;
  onClose?(id: string): void;
  /** Double click, which keeps a temporary tab open. */
  onPin?(id: string): void;
}

function TabTitle({ title, children }: { title: string | undefined; children: ReactElement }) {
  if (!title) return children;
  return <Tooltip content={title}>{children}</Tooltip>;
}

export function Tabs({ items, activeId, label, onSelect, onClose, onPin }: TabsProps) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const active = listRef.current?.querySelector(`[data-tab-id="${activeId}"]`);
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  function moveFocus(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const target = items[(index + step + items.length) % items.length];
    if (!target) return;
    onSelect(target.id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab-id="${target.id}"]`)?.focus();
  }

  return (
    <div ref={listRef} role="tablist" aria-label={label} className={styles.list}>
      {items.map((item, index) => {
        const active = item.id === activeId;
        return (
          <div
            key={item.id}
            role="presentation"
            className={styles.tab}
            data-active={active}
            data-preview={item.preview}
            data-tone={item.tone ?? 'accent'}
          >
            <TabTitle title={item.title}>
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={item.ariaLabel}
                tabIndex={active ? 0 : -1}
                data-tab-id={item.id}
                className={styles.trigger}
                onClick={() => onSelect(item.id)}
                onDoubleClick={() => onPin?.(item.id)}
                onKeyDown={(event) => moveFocus(event, index)}
              >
                {item.status && <StatusDot status={item.status} />}
                {item.icon && <span className={styles.icon}>{item.icon}</span>}
                <span className={styles.label}>{item.label}</span>
                {item.counts && (item.counts.added > 0 || item.counts.removed > 0) && (
                  <span className={styles.counts} aria-hidden>
                    {item.counts.added > 0 && (
                      <span className={styles.added}>+{item.counts.added}</span>
                    )}
                    {item.counts.removed > 0 && (
                      <span className={styles.removed}>−{item.counts.removed}</span>
                    )}
                  </span>
                )}
              </button>
            </TabTitle>
            {item.closable && onClose && (
              <button
                type="button"
                aria-label={t('common.close')}
                className={styles.close}
                onClick={() => onClose(item.id)}
              >
                <X size={12} aria-hidden />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
