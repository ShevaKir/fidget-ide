import { useEffect, useState } from 'react';
import type { Diagnostics } from '../../shared/ipc';

// Temporary diagnostics screen. Stage 0.1.3 replaces it with the app shell.
export function App() {
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);

  useEffect(() => {
    void window.fidget.getDiagnostics().then(setDiagnostics);
  }, []);

  return (
    <main className="diagnostics">
      <h1>Fidget IDE</h1>
      {diagnostics && (
        <dl>
          <dt>Electron</dt>
          <dd>{diagnostics.electronVersion}</dd>
          <dt>Platform</dt>
          <dd>{diagnostics.platform}</dd>
          <dt>claude</dt>
          <dd data-testid="claude-path">{diagnostics.claudePath ?? 'not found'}</dd>
        </dl>
      )}
    </main>
  );
}
