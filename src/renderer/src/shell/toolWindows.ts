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
import type { ToolSide } from '../store/layout';

export interface ToolWindow {
  id: string;
  side: ToolSide;
  icon: LucideIcon;
  /** Roadmap version where the real window arrives. */
  version: string;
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

registerToolWindow({ id: 'sessions', side: 'left', icon: MessageSquare, version: '0.1' });
registerToolWindow({ id: 'files', side: 'left', icon: Files, version: '0.2' });
registerToolWindow({ id: 'inspector', side: 'right', icon: Gauge, version: '0.2' });
registerToolWindow({ id: 'changes', side: 'right', icon: GitCompare, version: '0.2' });
registerToolWindow({ id: 'git', side: 'right', icon: GitBranch, version: '0.2' });
registerToolWindow({ id: 'artifacts', side: 'right', icon: Package, version: '0.4' });
registerToolWindow({ id: 'terminal', side: 'right', icon: SquareTerminal, version: '0.3' });
