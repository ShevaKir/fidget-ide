import { useEffect, useState } from 'react';
import type { ProjectInfo } from '../../../shared/ipc';
import { connectLayoutPersistence, useLayout, type ToolSide } from '../store/layout';
import { commands } from '../commands';
import { connectAgentState } from '../store/agent';
import { useProject } from '../store/project';
import { connectChanges } from '../store/changes';
import { connectTree } from '../store/tree';
import { useSessions } from '../store/session';
import { AppShell } from './AppShell';
import { TrustGate } from './TrustGate';
import { toolWindowsFor } from './toolWindows';

const EXTERNAL_POLL_MS = 3000;

/** Tool windows by side: a window that moved to the other side is dropped from the save. */
function knownToolIds(): Record<ToolSide, Set<string>> {
  const ids = (side: ToolSide) => new Set(toolWindowsFor(side).map((tool) => tool.id));
  return { left: ids('left'), right: ids('right') };
}

export function ProjectWindow({ project }: { project: ProjectInfo }) {
  const [trusted, setTrusted] = useState(project.trusted);

  useEffect(() => {
    document.title = project.name;
    useProject.setState({ root: project.path });
    if (project.layout) useLayout.getState().restore(project.layout, knownToolIds());
    const disconnectLayout = connectLayoutPersistence();
    if (useLayout.getState().tabs.length === 0) commands.execute('session.new');
    connectAgentState();
    const disconnectTree = connectTree();
    const disconnectChanges = connectChanges();
    const disconnectAgent = window.fidget.onAgentEvent(useSessions.getState().receive);
    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey && event.key === 'Tab') {
        event.preventDefault();
        commands.execute('session.focusNextWaiting');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    // The CLI has no event for a session started in a terminal, so its folder is checked.
    const refreshExternal = () => void useSessions.getState().refreshExternal();
    refreshExternal();
    const externalTimer = setInterval(refreshExternal, EXTERNAL_POLL_MS);

    return () => {
      clearInterval(externalTimer);
      disconnectLayout();
      disconnectTree();
      disconnectChanges();
      disconnectAgent();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [project]);

  if (!trusted) {
    return (
      <TrustGate
        project={project}
        onTrust={() => void window.fidget.trustProject().then(() => setTrusted(true))}
      />
    );
  }
  return <AppShell projectName={project.name} projectPath={project.path} />;
}
