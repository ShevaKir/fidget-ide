import { Fragment } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { useTranslation } from 'react-i18next';
import { panelLayoutStorage, useLayout, type ToolSide } from '../store/layout';
import { SectionLabel } from '../ui';
import styles from './ToolColumn.module.css';
import { toolWindowById } from './toolWindows';

export function ToolColumn({ side }: { side: ToolSide }) {
  const { t } = useTranslation();
  const open = useLayout((state) => state.openTools[side]);
  const placed = useLayout((state) => state.toolPlacement[side]);
  const windows = placed
    .filter((id) => open.includes(id))
    .map(toolWindowById)
    .filter((window) => window !== undefined);
  const panelIds = windows.map((window) => window.id);
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: `column-${side}`,
    panelIds,
    storage: panelLayoutStorage,
    onlySaveAfterUserInteractions: true,
  });

  return (
    <Group
      key={panelIds.join()}
      orientation="vertical"
      className={styles.column}
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
    >
      {windows.map((window, index) => (
        <Fragment key={window.id}>
          {index > 0 && <Separator className={styles.separator} />}
          <Panel id={window.id} minSize="80px">
            <section aria-label={t(`toolWindow.${window.id}`)} className={styles.window}>
              {window.component ? (
                <window.component />
              ) : (
                <>
                  <SectionLabel>{t(`toolWindow.${window.id}`)}</SectionLabel>
                  <p className={styles.stub}>{t('shell.comingIn', { version: window.version })}</p>
                </>
              )}
            </section>
          </Panel>
        </Fragment>
      ))}
    </Group>
  );
}
