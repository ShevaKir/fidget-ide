import { X } from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusDot, type Status } from './StatusDot';
import styles from './Tabs.module.css';

export interface TabItem {
  id: string;
  label: ReactNode;
  status?: Status;
  closable?: boolean;
}

interface TabsProps {
  items: TabItem[];
  activeId: string;
  label: string;
  onSelect(id: string): void;
  onClose?(id: string): void;
}

export function Tabs({ items, activeId, label, onSelect, onClose }: TabsProps) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);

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
          <div key={item.id} role="presentation" className={styles.tab} data-active={active}>
            <button
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-tab-id={item.id}
              className={styles.trigger}
              onClick={() => onSelect(item.id)}
              onKeyDown={(event) => moveFocus(event, index)}
            >
              {item.status && <StatusDot status={item.status} />}
              {item.label}
            </button>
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
