import MarkdownIt from 'markdown-it';
import { memo, useEffect, useMemo, useRef, type MouseEvent } from 'react';
import styles from './Markdown.module.css';

// html: false escapes raw HTML, which matters because agent output is untrusted.
const markdown = new MarkdownIt({ html: false, linkify: true });

interface MarkdownProps {
  text: string;
  /** Highlighting waits until the text stops changing. */
  streaming: boolean;
}

function openLink(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as HTMLElement).closest('a');
  if (!link) return;
  event.preventDefault();
  window.fidget.openExternal(link.href);
}

export const Markdown = memo(function Markdown({ text, streaming }: MarkdownProps) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: markdown.render(text) }), [text]);

  useEffect(() => {
    if (streaming) return;
    for (const code of ref.current?.querySelectorAll<HTMLElement>('pre code') ?? []) {
      const language = /language-(\S+)/.exec(code.className)?.[1];
      // Loaded on demand: the highlighter is a large part of the bundle.
      if (language) void import('./highlight').then((m) => m.highlightElement(code, language));
    }
  }, [html, streaming]);

  return (
    <div ref={ref} className={styles.markdown} onClick={openLink} dangerouslySetInnerHTML={html} />
  );
});
