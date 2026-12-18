import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { RevertDialog } from '../files/FileChangesView';
import { CloseTerminalDialog } from '../terminal/CloseTerminalDialog';
import { panelLayoutStorage, useLayout, type ToolSide } from '../store/layout';
import styles from './AppShell.module.css';
import { AppHeader } from './AppHeader';
import { CenterArea } from './CenterArea';
import { StatusBar } from './StatusBar';
import { ToolColumn } from './ToolColumn';
import { ToolGutter } from './ToolGutter';

const COLUMN_SIZE: Record<ToolSide, string> = { left: '250px', right: '320px' };

function ColumnPanel({ side }: { side: ToolSide }) {
  return (
    <Panel id={`column-${side}`} defaultSize={COLUMN_SIZE[side]} minSize="180px" maxSize="50%">
      <ToolColumn side={side} />
    </Panel>
  );
}

interface AppShellProps {
  projectName: string;
  projectPath: string;
  scratch: boolean;
}

export function AppShell({ projectName, projectPath, scratch }: AppShellProps) {
  const openTools = useLayout((state) => state.openTools);
  const leftOpen = openTools.left.length > 0;
  const rightOpen = openTools.right.length > 0;
  const panelIds = [
    ...(leftOpen ? ['column-left'] : []),
    'center',
    ...(rightOpen ? ['column-right'] : []),
  ];
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'columns',
    panelIds,
    storage: panelLayoutStorage,
    onlySaveAfterUserInteractions: true,
  });

  return (
    <div className={styles.shell}>
      <AppHeader projectName={projectName} projectPath={projectPath} scratch={scratch} />
      <RevertDialog />
      <CloseTerminalDialog />
      <div className={styles.body}>
        <ToolGutter side="left" />
        {/* Remount when a column appears, so its pixel default applies again. */}
        <Group
          key={panelIds.join()}
          orientation="horizontal"
          className={styles.columns}
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
        >
          {leftOpen && <ColumnPanel side="left" />}
          {leftOpen && <Separator className={styles.separator} />}
          <Panel id="center" minSize="320px">
            <CenterArea />
          </Panel>
          {rightOpen && <Separator className={styles.separator} />}
          {rightOpen && <ColumnPanel side="right" />}
        </Group>
        <ToolGutter side="right" />
      </div>
      <StatusBar inProject />
    </div>
  );
}
