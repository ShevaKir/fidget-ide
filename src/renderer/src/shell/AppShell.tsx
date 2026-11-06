import { Group, Panel, Separator } from 'react-resizable-panels';
import { useLayout, type ToolSide } from '../store/layout';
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

export function AppShell() {
  const openTools = useLayout((state) => state.openTools);
  const leftOpen = openTools.left.length > 0;
  const rightOpen = openTools.right.length > 0;

  return (
    <div className={styles.shell}>
      <AppHeader />
      <div className={styles.body}>
        <ToolGutter side="left" />
        {/* Remount when a column appears, so its pixel default applies again. */}
        <Group key={`${leftOpen}-${rightOpen}`} orientation="horizontal" className={styles.columns}>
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
      <StatusBar />
    </div>
  );
}
