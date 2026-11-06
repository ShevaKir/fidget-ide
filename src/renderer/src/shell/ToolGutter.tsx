import { SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useLayout, type ToolSide } from '../store/layout';
import { ToolButton, ToolCapsule } from '../ui';
import styles from './ToolGutter.module.css';
import { toolWindowsFor } from './toolWindows';

export function ToolGutter({ side }: { side: ToolSide }) {
  const { t } = useTranslation();
  const open = useLayout((state) => state.openTools[side]);

  return (
    <div className={styles.gutter} data-side={side}>
      <ToolCapsule label={t(`shell.tools.${side}`)}>
        {toolWindowsFor(side).map((window) => (
          <ToolButton
            key={window.id}
            icon={window.icon}
            label={t(`toolWindow.${window.id}`)}
            pressed={open.includes(window.id)}
            onClick={() =>
              commands.execute('toolWindow.toggle', {
                side,
                id: window.id,
              })
            }
          />
        ))}
      </ToolCapsule>
      {side === 'left' && (
        <div className={styles.settings}>
          <ToolCapsule label={t('shell.settingsGroup')}>
            <ToolButton icon={SlidersHorizontal} label={t('shell.settings')} disabled />
          </ToolCapsule>
        </div>
      )}
    </div>
  );
}
