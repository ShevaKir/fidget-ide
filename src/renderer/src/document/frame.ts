import { renderAsync } from 'docx-preview';
import '../styles/tokens.css';
import '../styles/scrollbars.css';
import './frame.css';
import type { DocumentReply, DocumentRequest } from './protocol';

/**
 * Shows a Word document page by page with docx-preview, which styles everything inline.
 * This page allows inline styles; the app window does not. Scripts stay the app's own.
 */
const container = document.getElementById('document') as HTMLElement;

/** Room around the page, as in the CSS below. */
const DESK_PX = 48;

/**
 * Word draws list bullets with private-use characters of the Symbol and Wingdings fonts,
 * which other systems do not have: they turn into empty boxes. Plain bullets replace them.
 */
const SYMBOL_BULLETS: Record<string, string> = {
  '\uf0b7': '\u2022',
  '\uf0a7': '\u25aa',
  '\uf0d8': '\u25b8',
  '\uf076': '\u25c6',
  '\uf0fc': '\u2713',
};

function fixSymbolBullets() {
  for (const style of document.querySelectorAll('style')) {
    let text = style.textContent;
    for (const [from, to] of Object.entries(SYMBOL_BULLETS)) text = text.replaceAll(from, to);
    style.textContent = text;
  }
}

/** Pages wider than the tab shrink to fit, like "fit width" for PDF; they never grow. */
function fitWidth() {
  const wrapper = container.querySelector<HTMLElement>('.docx-wrapper');
  const page = wrapper?.querySelector<HTMLElement>('section.docx');
  if (!wrapper || !page) return;
  wrapper.style.zoom = '1';
  const scale = Math.min(1, (window.innerWidth - DESK_PX) / page.offsetWidth);
  wrapper.style.zoom = String(scale);
}

window.addEventListener('resize', fitWidth);

function reply(message: DocumentReply) {
  window.parent.postMessage(message, '*');
}

window.addEventListener('message', (event: MessageEvent<DocumentRequest>) => {
  if (event.source !== window.parent || event.data?.type !== 'render') return;
  container.replaceChildren();
  renderAsync(event.data.data, container, undefined, {
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    // Pictures and fonts as data URLs, nothing left behind in blob storage.
    useBase64URL: true,
    // Content a document embeds from elsewhere is not shown.
    renderAltChunks: false,
    renderComments: false,
  }).then(
    () => {
      fixSymbolBullets();
      fitWidth();
      reply({ type: 'rendered' });
    },
    () => reply({ type: 'failed' }),
  );
});

// The frame never navigates: links go to the app, which opens web links in the browser.
document.addEventListener('click', (event) => {
  const link = (event.target as HTMLElement).closest('a');
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (href.startsWith('#')) {
    document.getElementById(href.slice(1))?.scrollIntoView();
  } else {
    reply({ type: 'link', href: link.href });
  }
});

reply({ type: 'ready' });
