import type { WindowContext } from '../../shared/ipc';
import { Launcher } from './launcher/Launcher';
import { ProjectWindow } from './shell/ProjectWindow';

export function App({ context }: { context: WindowContext }) {
  if (context.kind === 'launcher') return <Launcher />;
  return <ProjectWindow project={context.project} />;
}
