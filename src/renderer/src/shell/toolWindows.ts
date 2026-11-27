import {
  Files,
  Gauge,
  GitBranch,
  GitCompare,
  MessageSquare,
  Package,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { ChangesWindow } from '../files/ChangesWindow';
import { FilesWindow } from '../files/FilesWindow';
import { GitWindow } from '../git/GitWindow';
import { InspectorWindow } from '../inspector/InspectorWindow';
import { useOverviewIndicator } from '../inspector/useOverviewSession';
import { SessionsWindow } from '../session/SessionsWindow';
import type { ToolSide } from '../store/layout';

export interface ToolWindow {
  id: string;
  /** Where the window starts; the user can drag it elsewhere (D-116). */
  side: ToolSide;
  icon: LucideIcon;
  /** Roadmap version where the real window arrives; used by the placeholder. */
  version: string;
  component?: ComponentType;
  /** A hook: a dot on the window's button when something inside needs attention. */
  useIndicator?: () => 'waiting' | 'error' | undefined;
}

const registry: ToolWindow[] = [];

export function registerToolWindow(window: ToolWindow): void {
  if (registry.some((item) => item.id === window.id)) {
    throw new Error(`Duplicate tool window: ${window.id}`);
  }
  registry.push(window);
}

export function toolWindowsFor(side: ToolSide): ToolWindow[] {
  return registry.filter((window) => window.side === side);
}

export function toolWindowById(id: string): ToolWindow | undefined {
  return registry.find((window) => window.id === id);
}

/** Every window with its default side, in registration order. */
export function allToolWindows(): ToolWindow[] {
  return [...registry];
}

registerToolWindow({
  id: 'sessions',
  side: 'left',
  icon: MessageSquare,
  version: '0.1',
  component: SessionsWindow,
});
registerToolWindow({
  id: 'files',
  side: 'left',
  icon: Files,
  version: '0.2',
  component: FilesWindow,
});
registerToolWindow({
  id: 'changes',
  side: 'left',
  icon: GitCompare,
  version: '0.2',
  component: ChangesWindow,
});
registerToolWindow({
  id: 'inspector',
  side: 'right',
  icon: Gauge,
  version: '0.2',
  component: InspectorWindow,
  useIndicator: useOverviewIndicator,
});
registerToolWindow({
  id: 'git',
  side: 'right',
  icon: GitBranch,
  version: '0.2',
  component: GitWindow,
});
registerToolWindow({ id: 'artifacts', side: 'right', icon: Package, version: '0.4' });
registerToolWindow({ id: 'terminal', side: 'right', icon: SquareTerminal, version: '0.3' });
