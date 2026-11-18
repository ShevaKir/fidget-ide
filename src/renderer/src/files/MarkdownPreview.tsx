import MarkdownIt from 'markdown-it';
import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import markdownStyles from '../session/Markdown.module.css';
import styles from './MarkdownPreview.module.css';
import { resolveRelative } from './preview';

// Files in a project are untrusted like agent output (D-045): raw HTML stays text.
const markdown = new MarkdownIt({ html: false, linkify: true });

// Pictures load through main as data URLs; a plain `src` would reach the disk directly.
markdown.renderer.rules.image = (tokens, index) => {
  const token = tokens[index];
  const src = String(token?.attrGet('src') ?? '');
  const alt = markdown.utils.escapeHtml(token?.content ?? '');
  return `<img data-src="${markdown.utils.escapeHtml(src)}" alt="${alt}">`;
};

/**
 * Draws a diagram as an <img>: its SVG carries <style> blocks, which the page's CSP
 * blocks in the document but allows inside an image.
 */
async function showDiagram(code: HTMLElement, failed: string): Promise<void> {
  const block = code.closest('pre');
  if (!block) return;
  try {
    // Loaded on demand: Mermaid is large and draws in its own frame.
    const { renderDiagram } = await import('../diagram/client');
    const svg = await renderDiagram(code.textContent);
    const image = document.createElement('img');
    image.className = styles.diagram ?? '';
    image.alt = '';
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    block.replaceWith(image);
  } catch {
    const note = document.createElement('p');
    note.className = styles.diagramError ?? '';
    note.textContent = failed;
    block.before(note);
  }
}

interface MarkdownPreviewProps {
  path: string;
  text: string;
}

/** A Markdown file as a page: pictures from the project, diagrams, colored code. */
export function MarkdownPreview({ path, text }: MarkdownPreviewProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: markdown.render(text) }), [text]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    for (const image of root.querySelectorAll<HTMLImageElement>('img[data-src]')) {
      const target = resolveRelative(path, image.dataset['src'] ?? '');
      // Pictures from the web are not loaded: the CSP allows none, and it keeps the app offline.
      if (!target) {
        image.replaceWith(document.createTextNode(image.alt));
        continue;
      }
      void window.fidget.readProjectImage(target).then(
        (content) => {
          if (content.kind === 'image') image.src = content.url;
          else image.replaceWith(document.createTextNode(image.alt));
        },
        () => image.replaceWith(document.createTextNode(image.alt)),
      );
    }
    for (const code of root.querySelectorAll<HTMLElement>('pre code')) {
      const language = /language-(\S+)/.exec(code.className)?.[1];
      if (language === 'mermaid') {
        void showDiagram(code, t('files.preview.diagramFailed'));
      } else if (language) {
        void import('../session/highlight').then((module) =>
          module.highlightElement(code, language),
        );
      }
    }
  }, [html, path, t]);

  function openLink(event: MouseEvent<HTMLDivElement>) {
    const link = (event.target as HTMLElement).closest('a');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href') ?? '';
    const target = resolveRelative(path, href);
    if (target) commands.execute('projectFile.view', { path: target });
    else if (!href.startsWith('#')) window.fidget.openExternal(link.href);
  }

  return (
    <div className={styles.page}>
      <article
        ref={ref}
        className={`${markdownStyles.markdown} ${styles.document}`}
        onClick={openLink}
        dangerouslySetInnerHTML={html}
      />
    </div>
  );
}
