import * as RadixContextMenu from '@radix-ui/react-context-menu';
import type { ReactNode } from 'react';
import styles from './Overlay.module.css';

interface ContextMenuProps {
  /** One element; it opens the menu on right click and on the context menu key. */
  trigger: ReactNode;
  children: ReactNode;
  onOpenChange?(open: boolean): void;
}

export function ContextMenu({ trigger, children, onOpenChange }: ContextMenuProps) {
  return (
    // modal={false} skips the scroll lock, whose inline <style> the CSP blocks.
    <RadixContextMenu.Root modal={false} {...(onOpenChange ? { onOpenChange } : {})}>
      <RadixContextMenu.Trigger asChild>{trigger}</RadixContextMenu.Trigger>
      <RadixContextMenu.Portal>
        <RadixContextMenu.Content className={styles.menu}>{children}</RadixContextMenu.Content>
      </RadixContextMenu.Portal>
    </RadixContextMenu.Root>
  );
}

interface ContextMenuItemProps {
  children: ReactNode;
  disabled?: boolean;
  onSelect(): void;
}

export function ContextMenuItem({ children, disabled, onSelect }: ContextMenuItemProps) {
  return (
    <RadixContextMenu.Item className={styles.item} disabled={disabled} onSelect={onSelect}>
      <span className={styles.itemText}>{children}</span>
    </RadixContextMenu.Item>
  );
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className={styles.separator} />;
}
