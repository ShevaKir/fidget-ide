import type { DiagramReply, DiagramRequest } from './protocol';
import styles from './client.module.css';

let frame: Promise<HTMLIFrameElement> | null = null;
let nextId = 0;
const pending = new Map<number, { resolve(svg: string): void; reject(): void }>();

/** One hidden frame for the whole window, created with the first diagram. */
function getFrame(): Promise<HTMLIFrameElement> {
  return (frame ??= new Promise((resolve) => {
    const element = document.createElement('iframe');
    element.className = styles.frame ?? '';
    element.title = 'diagram renderer';
    element.setAttribute('aria-hidden', 'true');
    element.tabIndex = -1;
    window.addEventListener('message', (event: MessageEvent<DiagramReply>) => {
      if (event.source !== element.contentWindow) return;
      const message = event.data;
      if (message.type === 'ready') {
        resolve(element);
        return;
      }
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.type === 'rendered') request?.resolve(message.svg);
      else request?.reject();
    });
    element.src = 'diagram.html';
    document.body.append(element);
  }));
}

/** The diagram as SVG text, drawn in the frame. */
export async function renderDiagram(source: string): Promise<string> {
  const target = await getFrame();
  nextId += 1;
  const id = nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const request: DiagramRequest = { type: 'render', id, source };
    target.contentWindow?.postMessage(request, '*');
  });
}
