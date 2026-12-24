import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectInfo } from '../../../shared/ipc';
import { connectLayoutPersistence, useLayout } from '../store/layout';
import { commands } from '../commands';
import { DeleteArtifactDialog } from '../artifacts/DeleteArtifactDialog';
import { ImageViewer } from '../session/ImageViewer';
import { connectArtifacts } from '../store/artifacts';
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

/**
 * Cmd/Ctrl+F while a file view is the open tab. A field outside the view, such as the
 * commit message, keeps the key; the view's own find field takes it again.
 */
function isFind(event: KeyboardEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  if (event.key.toLowerCase() !== 'f') return false;
  const { tabs, activeTabId } = useLayout.getState();
  if (tabs.find((tab) => tab.id === activeTabId)?.kind !== 'view') return false;
  const target = event.target;
  return !(
    target instanceof HTMLElement &&
    target.matches('input, textarea, [contenteditable="true"]') &&
    !target.closest('[role="search"]')
  );
}

export function ProjectWindow({ project }: { project: ProjectInfo }) {
  const { t } = useTranslation();
  const [trusted, setTrusted] = useState(project.trusted);

  useEffect(() => {
    document.title = project.scratch ? t('scratch.title') : project.name;
  }, [project, t]);

  useEffect(() => {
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
    const disconnectArtifacts = connectArtifacts();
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
      } else if (isFind(event)) {
        event.preventDefault();
        commands.execute('projectFile.find');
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
      disconnectArtifacts();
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
  return (
    <>
      <AppShell projectName={project.name} projectPath={project.path} scratch={project.scratch} />
      <ImageViewer />
      <DeleteArtifactDialog />
    </>
  );
}
