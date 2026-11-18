import mammoth from 'mammoth';
import { useEffect, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import markdownStyles from '../session/Markdown.module.css';
import markdownPage from './MarkdownPreview.module.css';
import styles from './OfficePreview.module.css';

type Loaded = { kind: 'html'; html: string } | { kind: 'failed'; reason: string } | null;

/**
 * A Word document as a page (0.3.3+): headings, lists, tables, pictures and links.
 * Mammoth keeps the meaning, not the exact layout: fonts, columns and page breaks go.
 */
export function DocumentPreview({ path, version }: { path: string; version: number }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded>(null);

  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const content = await window.fidget.readProjectBinary(path);
        if (content.kind === 'tooLarge') {
          if (!stale) setLoaded({ kind: 'failed', reason: 'tooLarge' });
          return;
        }
        const arrayBuffer = content.data.buffer.slice(
          content.data.byteOffset,
          content.data.byteOffset + content.data.byteLength,
        ) as ArrayBuffer;
        // Mammoth builds its own HTML from the document's parts: text is escaped and
        // pictures become data URLs, which the CSP allows.
        const result = await mammoth.convertToHtml(
          { arrayBuffer },
          // Word's own title styles are headings too, not plain paragraphs.
          {
            styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"],
          },
        );
        if (!stale) setLoaded({ kind: 'html', html: result.value });
      } catch {
        if (!stale) setLoaded({ kind: 'failed', reason: 'broken' });
      }
    })();
    return () => {
      stale = true;
    };
  }, [path, version]);

  function openLink(event: MouseEvent<HTMLElement>) {
    const link = (event.target as HTMLElement).closest('a');
    if (!link) return;
    event.preventDefault();
    if (!link.getAttribute('href')?.startsWith('#')) window.fidget.openExternal(link.href);
  }

  if (loaded?.kind === 'failed')
    return <p className={styles.notice}>{t(`files.office.${loaded.reason}`)}</p>;
  if (loaded?.kind !== 'html') return null;
  return (
    <div className={markdownPage.page}>
      <article
        className={`${markdownStyles.markdown} ${markdownPage.document} ${styles.document}`}
        onClick={openLink}
        dangerouslySetInnerHTML={{ __html: loaded.html }}
      />
    </div>
  );
}
