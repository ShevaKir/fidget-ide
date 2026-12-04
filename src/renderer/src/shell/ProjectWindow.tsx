import { useEffect, useState } from 'react';
import type { ProjectInfo } from '../../../shared/ipc';
import { connectLayoutPersistence, useLayout } from '../store/layout';
import { commands } from '../commands';
import { connectAgentState } from '../store/agent';
import { useProject } from '../store/project';
import { connectChanges } from '../store/changes';
import { connectGit } from '../store/git';
import { connectLanguages } from '../store/languages';
import { connectTerminals } from '../store/terminals';
import { connectTree } from '../store/tree';
import { useSessions } from '../store/session';
import { AppShell } from './AppShell';
import { TrustGate } from './TrustGate';
import { placeTools } from './placement';
import { allToolWindows } from './toolWindows';

const EXTERNAL_POLL_MS = 3000;

export function ProjectWindow({ project }: { project: ProjectInfo }) {
  const [trusted, setTrusted] = useState(project.trusted);

  useEffect(() => {
    document.title = project.name;
    useProject.setState({ root: project.path });
    // Windows sit where the user put them; a saved layout opens only what is on each side.
    const placement = placeTools(project.toolPlacement, allToolWindows());
    useLayout.getState().setToolPlacement(placement);
    if (project.layout) {
      useLayout.getState().restore(project.layout, {
        left: new Set(placement.left),
        right: new Set(placement.right),
      });
    }
    const disconnectPlacement = window.fidget.onToolPlacementChanged((saved) =>
      useLayout.getState().setToolPlacement(placeTools(saved, allToolWindows())),
    );
    const disconnectLayout = connectLayoutPersistence();
    if (useLayout.getState().tabs.length === 0) commands.execute('session.new');
    connectAgentState();
    const disconnectTree = connectTree();
    const disconnectChanges = connectChanges();
    const disconnectGit = connectGit();
    const disconnectLanguages = connectLanguages();
    const disconnectTerminals = connectTerminals();
    const disconnectAgent = window.fidget.onAgentEvent(useSessions.getState().receive);
    // A click on a notification or the tray icon.
    const disconnectFocus = window.fidget.onFocusSession((id) =>
      commands.execute('session.openPast', { id }),
    );
    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey && event.key === 'Tab') {
        event.preventDefault();
        commands.execute('session.focusNextWaiting');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    // The CLI has no event for a session started in a terminal, so its folder is checked.
    void useSessions.getState().loadDefaultMode();
    const refreshExternal = () => void useSessions.getState().refreshExternal();
    refreshExternal();
    const externalTimer = setInterval(refreshExternal, EXTERNAL_POLL_MS);

    return () => {
      clearInterval(externalTimer);
      disconnectLayout();
      disconnectTree();
      disconnectChanges();
      disconnectGit();
      disconnectLanguages();
      disconnectTerminals();
      disconnectPlacement();
      disconnectAgent();
      disconnectFocus();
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
