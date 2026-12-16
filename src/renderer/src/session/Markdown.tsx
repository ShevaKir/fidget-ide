import MarkdownIt from 'markdown-it';
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Browser } from '../../../shared/ipc';
import { commands } from '../commands';
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from '../ui';
import styles from './Markdown.module.css';

// html: false escapes raw HTML, which matters because agent output is untrusted.
const markdown = new MarkdownIt({ html: false, linkify: true });

/** How long the check mark stays after a copy. */
const COPIED_MS = 1500;

/** Lucide's "copy" and "check": the block's HTML is a string, so no React icons here. */
const icon = (body: string, name: string) =>
  `<svg class="${name}" xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const COPY_ICON = icon(
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  styles.copyIcon ?? '',
);
const CHECK_ICON = icon('<path d="M20 6 9 17l-5-5"/>', styles.checkIcon ?? '');

/** Every code block gets a copy button in its corner. */
for (const rule of ['fence', 'code_block'] as const) {
  const original = markdown.renderer.rules[rule];
  if (!original) continue;
  markdown.renderer.rules[rule] = (tokens, index, options, env, self) => {
    const copyLabel: unknown = env?.['copyLabel'];
    const label = markdown.utils.escapeHtml(typeof copyLabel === 'string' ? copyLabel : '');
    return (
      `<div class="${styles.codeBlock}">${original(tokens, index, options, env, self)}` +
      `<button type="button" class="${styles.copyCode}" data-copy-code aria-label="${label}" title="${label}">` +
      `${COPY_ICON}${CHECK_ICON}</button></div>`
    );
  };
}

interface MarkdownProps {
  text: string;
  /** Highlighting waits until the text stops changing. */
  streaming: boolean;
}

/** Copies the code of the block whose button was pressed; the label says so for a moment. */
function copyCode(button: HTMLElement, copied: string) {
  const code = button.parentElement?.querySelector('pre')?.textContent ?? '';
  const label = button.getAttribute('aria-label') ?? '';
  void commands.executeAsync('text.copy', { text: code.replace(/\n$/, '') }).then(() => {
    button.dataset['copied'] = 'true';
    button.setAttribute('aria-label', copied);
    button.title = copied;
    setTimeout(() => {
      delete button.dataset['copied'];
      button.setAttribute('aria-label', label);
      button.title = label;
    }, COPIED_MS);
  });
}

function handleClick(event: MouseEvent<HTMLDivElement>, copied: string) {
  const target = event.target as HTMLElement;
  const button = target.closest<HTMLElement>('[data-copy-code]');
  if (button) {
    copyCode(button, copied);
    return;
  }
  const link = target.closest('a');
  if (!link) return;
  event.preventDefault();
  window.fidget.openExternal(link.href);
}

export const Markdown = memo(function Markdown({ text, streaming }: MarkdownProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const copyLabel = t('session.copyCode');
  const html = useMemo(() => ({ __html: markdown.render(text, { copyLabel }) }), [text, copyLabel]);

  useEffect(() => {
    if (streaming) return;
    for (const code of ref.current?.querySelectorAll<HTMLElement>('pre code') ?? []) {
      const language = /language-(\S+)/.exec(code.className)?.[1];
      // Loaded on demand: the highlighter is a large part of the bundle.
      if (language) void import('./highlight').then((m) => m.highlightElement(code, language));
    }
  }, [html, streaming]);

  // Right click on a link: open it in a browser of choice or copy it.
  const [link, setLink] = useState<string | null>(null);
  const [browsers, setBrowsers] = useState<Browser[]>([]);

  function openMenu(event: MouseEvent<HTMLDivElement>) {
    const href = (event.target as HTMLElement).closest('a')?.href ?? '';
    const protocol = /^([a-z]+):/i.exec(href)?.[1]?.toLowerCase();
    if (!protocol || !['http', 'https', 'mailto'].includes(protocol)) {
      // Not a link: no menu here.
      event.preventDefault();
      return;
    }
    setLink(href);
    if (protocol !== 'mailto') void window.fidget.listBrowsers().then(setBrowsers, () => {});
  }

  const web = link !== null && /^https?:/i.test(link);
  return (
    <ContextMenu
      trigger={
        <div
          ref={ref}
          className={styles.markdown}
          onClick={(event) => handleClick(event, t('session.copied'))}
          onContextMenu={openMenu}
          dangerouslySetInnerHTML={html}
        />
      }
    >
      {link !== null && (
        <>
          <ContextMenuItem onSelect={() => commands.execute('link.open', { url: link })}>
            {t('session.link.open')}
          </ContextMenuItem>
          {web && browsers.length > 0 && <ContextMenuSeparator />}
          {web &&
            browsers.map((browser) => (
              <ContextMenuItem
                key={browser.id}
                onSelect={() => commands.execute('link.openIn', { url: link, browser: browser.id })}
              >
                {t('session.link.openIn', { name: browser.name })}
              </ContextMenuItem>
            ))}
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => commands.execute('text.copy', { text: link })}>
            {t('session.link.copy')}
          </ContextMenuItem>
        </>
      )}
    </ContextMenu>
  );
});
