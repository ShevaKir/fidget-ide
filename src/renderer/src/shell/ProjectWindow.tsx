import { useEffect, useState } from 'react';
import type { ProjectInfo } from '../../../shared/ipc';
import { connectLayoutPersistence, useLayout } from '../store/layout';
import { AppShell } from './AppShell';
import { TrustGate } from './TrustGate';
import { toolWindowsFor } from './toolWindows';

function knownToolIds(): Set<string> {
  return new Set([...toolWindowsFor('left'), ...toolWindowsFor('right')].map((tool) => tool.id));
}

export function ProjectWindow({ project }: { project: ProjectInfo }) {
  const [trusted, setTrusted] = useState(project.trusted);

  useEffect(() => {
    document.title = project.name;
    if (project.layout) useLayout.getState().restore(project.layout, knownToolIds());
    return connectLayoutPersistence();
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
