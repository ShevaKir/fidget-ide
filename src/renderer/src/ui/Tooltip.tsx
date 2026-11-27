import * as RadixTooltip from '@radix-ui/react-tooltip';
import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import { DEFAULT_HINT_DELAY } from '../../../shared/app-settings';
import { useAppSettings } from '../store/appSettings';
import styles from './Overlay.module.css';

const HintsEnabled = createContext(true);

/**
 * Hints wait until the pointer rests on a control, so moving across the window does not
 * flash them. Each one waits anew, even right after another hint: no instant chain (D-118).
 * The wait comes from the settings; 0 turns hints off.
 */
export function HintsProvider({ children }: { children: ReactNode }) {
  const delay = useAppSettings((state) => state.value?.hintDelay ?? DEFAULT_HINT_DELAY);
  return (
    <HintsEnabled.Provider value={delay > 0}>
      <RadixTooltip.Provider delayDuration={delay} skipDelayDuration={0}>
        {children}
      </RadixTooltip.Provider>
    </HintsEnabled.Provider>
  );
}

interface TooltipProps extends Record<string, unknown> {
  content: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactElement;
}

/**
 * Other props go to the trigger, so a tooltip can sit inside another trigger, such as a
 * context menu's.
 */
export function Tooltip({ content, side, children, ...trigger }: TooltipProps) {
  // The trigger stays, so props it passes on to the control keep working.
  const enabled = useContext(HintsEnabled);
  return (
    <RadixTooltip.Root {...(enabled ? {} : { open: false })}>
      <RadixTooltip.Trigger asChild {...trigger}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content className={styles.tooltip} side={side} sideOffset={6}>
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
