import mermaid from 'mermaid';
import type { DiagramReply, DiagramRequest } from './protocol';

/**
 * Draws Mermaid diagrams for the app window. Mermaid styles its SVG with inline styles
 * while it lays it out; this page allows them, the app window does not (0.3.2).
 * Scripts stay limited to the app's own files here too.
 */
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'dark',
  // The SVG is shown as an <img>, which cannot load web fonts: measure with system ones.
  fontFamily: 'system-ui, sans-serif',
  flowchart: { htmlLabels: false },
});

let count = 0;

window.addEventListener('message', (event: MessageEvent<DiagramRequest>) => {
  if (event.source !== window.parent || event.data?.type !== 'render') return;
  const { id, source } = event.data;
  count += 1;
  mermaid.render(`diagram-${count}`, source).then(
    ({ svg }) => reply({ type: 'rendered', id, svg }),
    () => reply({ type: 'failed', id }),
  );
});

function reply(message: DiagramReply) {
  window.parent.postMessage(message, '*');
}

reply({ type: 'ready' });
