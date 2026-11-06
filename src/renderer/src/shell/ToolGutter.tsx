import { SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useLayout, type ToolSide } from '../store/layout';
import { ToolButton, ToolCapsule, Tooltip } from '../ui';
import styles from './ToolGutter.module.css';
import { toolWindowsFor } from './toolWindows';

const MODIFIER_LABEL = navigator.userAgent.includes('Mac') ? 'Cmd' : 'Ctrl';

export function ToolGutter({ side }: { side: ToolSide }) {
  const { t } = useTranslation();
  const open = useLayout((state) => state.openTools[side]);

  return (
    <div className={styles.gutter} data-side={side}>
      <ToolCapsule label={t(`shell.tools.${side}`)}>
        {toolWindowsFor(side).map((window) => (
          <Tooltip
            key={window.id}
            side={side === 'left' ? 'right' : 'left'}
            content={t('shell.openAlongside', { key: MODIFIER_LABEL })}
          >
            <ToolButton
              icon={window.icon}
              label={t(`toolWindow.${window.id}`)}
              pressed={open.includes(window.id)}
              onClick={(event) => {
                const add = event.metaKey || event.ctrlKey;
                const command = add ? 'toolWindow.toggle' : 'toolWindow.select';
                commands.execute(command, { side, id: window.id });
              }}
            />
          </Tooltip>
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
