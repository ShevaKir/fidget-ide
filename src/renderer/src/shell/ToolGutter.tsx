import { SlidersHorizontal } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { commands, SETTINGS_TAB_ID } from '../commands';
import { useLayout, type ToolSide } from '../store/layout';
import { ContextMenu, ContextMenuItem, ToolButton, ToolCapsule, Tooltip } from '../ui';
import styles from './ToolGutter.module.css';
import { toolWindowById, type ToolWindow } from './toolWindows';

const MODIFIER_LABEL = navigator.userAgent.includes('Mac') ? 'Cmd' : 'Ctrl';

/** The drag carries the window id; other drop targets, such as the prompt, ignore it. */
const DRAG_TYPE = 'application/x-fidget-tool';

const useNoIndicator = () => undefined;

const otherSide = (side: ToolSide): ToolSide => (side === 'left' ? 'right' : 'left');

function isToolDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(DRAG_TYPE);
}

function GutterButton({
  side,
  window,
  index,
  count,
  onDragOverButton,
}: {
  side: ToolSide;
  window: ToolWindow;
  index: number;
  count: number;
  onDragOverButton(index: number): void;
}) {
  const { t } = useTranslation();
  const open = useLayout((state) => state.openTools[side]);
  // Each button is keyed by its window, so the hook stays the same between renders.
  const useIndicator = window.useIndicator ?? useNoIndicator;
  const indicator = useIndicator();
  const move = (to: ToolSide, at: number) =>
    commands.execute('toolWindow.move', { id: window.id, side: to, index: at });

  return (
    <ContextMenu
      trigger={
        <Tooltip side={otherSide(side)} content={t('shell.openAlongside', { key: MODIFIER_LABEL })}>
          <ToolButton
            icon={window.icon}
            label={t(`toolWindow.${window.id}`)}
            pressed={open.includes(window.id)}
            data-indicator={indicator}
            {...(indicator ? { indicator } : {})}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(DRAG_TYPE, window.id);
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(event) => {
              if (!isToolDrag(event)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              const box = event.currentTarget.getBoundingClientRect();
              const after = event.clientY > box.top + box.height / 2;
              onDragOverButton(after ? index + 1 : index);
            }}
            onClick={(event) => {
              const add = event.metaKey || event.ctrlKey;
              const command = add ? 'toolWindow.toggle' : 'toolWindow.select';
              commands.execute(command, { side, id: window.id });
            }}
          />
        </Tooltip>
      }
    >
      <ContextMenuItem disabled={index === 0} onSelect={() => move(side, index - 1)}>
        {t('shell.moveTool.up')}
      </ContextMenuItem>
      <ContextMenuItem disabled={index === count - 1} onSelect={() => move(side, index + 2)}>
        {t('shell.moveTool.down')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => move(otherSide(side), Number.MAX_SAFE_INTEGER)}>
        {t(side === 'left' ? 'shell.moveTool.right' : 'shell.moveTool.left')}
      </ContextMenuItem>
    </ContextMenu>
  );
}

/**
 * The buttons of one side. A button drags up, down or to the other side; its context
 * menu does the same from the keyboard (D-116).
 */
export function ToolGutter({ side }: { side: ToolSide }) {
  const { t } = useTranslation();
  const placed = useLayout((state) => state.toolPlacement[side]);
  const settingsActive = useLayout((state) => state.activeTabId === SETTINGS_TAB_ID);
  const windows = placed.map(toolWindowById).filter((window) => window !== undefined);
  // Where a dragged window would land, shown as a line between buttons.
  const [dropAt, setDropAt] = useState<number | null>(null);

  function handleDragOver(event: DragEvent, index: number) {
    if (!isToolDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropAt(index);
  }

  function handleDrop(event: DragEvent) {
    if (!isToolDrag(event)) return;
    event.preventDefault();
    const id = event.dataTransfer.getData(DRAG_TYPE);
    if (id && dropAt !== null) commands.execute('toolWindow.move', { id, side, index: dropAt });
    setDropAt(null);
  }

  return (
    <div
      className={styles.gutter}
      data-side={side}
      data-testid={`gutter-${side}`}
      onDragOver={(event) => {
        // Past the last button, or a side with no buttons left: the window goes last.
        if (event.target === event.currentTarget) handleDragOver(event, windows.length);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropAt(null);
      }}
      onDrop={handleDrop}
    >
      <div
        className={styles.drop}
        onDragOver={(event) => {
          if (event.target === event.currentTarget) handleDragOver(event, windows.length);
        }}
      >
        <ToolCapsule label={t(`shell.tools.${side}`)}>
          {windows.map((window, index) => (
            <div key={window.id} className={styles.slot}>
              {dropAt === index && <span className={styles.dropLine} data-testid="drop-line" />}
              <GutterButton
                side={side}
                window={window}
                index={index}
                count={windows.length}
                onDragOverButton={(at) => setDropAt(at)}
              />
            </div>
          ))}
          {dropAt === windows.length && (
            <span className={styles.dropLine} data-testid="drop-line" />
          )}
        </ToolCapsule>
      </div>
      {side === 'left' && (
        <div className={styles.settings}>
          <ToolCapsule label={t('shell.settingsGroup')}>
            <ToolButton
              icon={SlidersHorizontal}
              label={t('shell.settingsButton')}
              aria-label={t('shell.settings')}
              pressed={settingsActive}
              onClick={() => commands.execute('settings.open')}
            />
          </ToolCapsule>
        </div>
      )}
    </div>
  );
}
