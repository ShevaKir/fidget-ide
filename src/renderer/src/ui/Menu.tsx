import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Overlay.module.css';

interface MenuProps {
  trigger: ReactNode;
  children: ReactNode;
  /** Focus goes back to the trigger unless this prevents it, say to focus a text field. */
  onCloseAutoFocus?: (event: Event) => void;
}

export function Menu({ trigger, children, onCloseAutoFocus }: MenuProps) {
  return (
    // modal={false} skips the scroll lock, whose inline <style> the CSP blocks.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={styles.menu}
          sideOffset={4}
          align="start"
          {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface MenuItemProps {
  children: ReactNode;
  selected?: boolean | undefined;
  description?: string | undefined;
  disabled?: boolean;
  onSelect?(): void;
}

export function MenuItem({ children, selected, description, disabled, onSelect }: MenuItemProps) {
  return (
    <DropdownMenu.Item
      className={styles.item}
      data-selected={selected}
      disabled={disabled}
      onSelect={onSelect}
    >
      <span className={styles.check}>{selected && <Check size={13} aria-hidden />}</span>
      <span className={styles.itemText}>
        {children}
        {description && <small>{description}</small>}
      </span>
    </DropdownMenu.Item>
  );
}

/** A heading inside a menu, such as a group of agents. */
export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className={styles.label}>{children}</DropdownMenu.Label>;
}
