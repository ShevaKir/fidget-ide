import { CaseSensitive, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, Tooltip } from '../ui';
import { findAll, indexText, MAX_MATCHES, rangeOf, scrollToRange } from './find';
import styles from './FindBar.module.css';

const MATCHES = 'file-find';
const CURRENT = 'file-find-current';

function clearHighlights() {
  CSS.highlights.delete(MATCHES);
  CSS.highlights.delete(CURRENT);
}

/**
 * Find in the text of a file view. Matches are painted with the CSS Custom Highlight API,
 * so the view's own DOM, with its colored code, stays untouched. It searches again when
 * the content changes, such as when the highlighter colors the code or the file reloads.
 */
export function FindBar({
  root,
  focusRequest,
  onClose,
}: {
  root: RefObject<HTMLElement | null>;
  /** Grows with every shortcut press: the field takes focus again. */
  focusRequest: number;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [current, setCurrent] = useState(0);
  // Set by the user's steps through matches; a reload of the content does not scroll.
  const reveal = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusRequest]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let frame = 0;
    function search() {
      if (!element) return;
      const index = indexText(element);
      setRanges(findAll(index.text, query, matchCase).map((match) => rangeOf(index, match)));
    }
    search();
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(search);
    });
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [root, query, matchCase]);

  const shown = Math.min(current, Math.max(ranges.length - 1, 0));
  useEffect(() => {
    const active = ranges[shown];
    CSS.highlights.set(MATCHES, new Highlight(...ranges.filter((range) => range !== active)));
    if (active) {
      const highlight = new Highlight(active);
      highlight.priority = 1;
      CSS.highlights.set(CURRENT, highlight);
      if (reveal.current) scrollToRange(active);
    } else {
      CSS.highlights.delete(CURRENT);
    }
    if (ranges.length > 0) reveal.current = false;
  }, [ranges, shown]);

  useEffect(() => clearHighlights, []);

  /** A new query starts at the first match. */
  function restart() {
    setCurrent(0);
    reveal.current = true;
  }

  function step(by: number) {
    if (ranges.length === 0) return;
    reveal.current = true;
    setCurrent((shown + by + ranges.length) % ranges.length);
  }

  function onKeyDown(event: KeyboardEvent) {
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (
      event.key === 'Enter' ||
      event.key === 'F3' ||
      (mod && event.key.toLowerCase() === 'g')
    ) {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    }
  }

  const count =
    query === ''
      ? ''
      : ranges.length === 0
        ? t('files.find.none')
        : t(ranges.length >= MAX_MATCHES ? 'files.find.countMore' : 'files.find.count', {
            current: shown + 1,
            total: ranges.length,
          });

  return (
    <div className={styles.bar} role="search" onKeyDown={onKeyDown}>
      <input
        ref={input}
        className={styles.field}
        aria-label={t('files.find.label')}
        placeholder={t('files.find.placeholder')}
        value={query}
        spellCheck={false}
        data-empty={query !== '' && ranges.length === 0}
        onChange={(event) => {
          setQuery(event.target.value);
          restart();
        }}
      />
      <span className={styles.count} aria-live="polite">
        {count}
      </span>
      <Tooltip content={t('files.find.matchCase')}>
        <IconButton
          aria-label={t('files.find.matchCase')}
          pressed={matchCase}
          className={styles.button}
          onClick={() => {
            setMatchCase((value) => !value);
            restart();
          }}
        >
          <CaseSensitive size={14} aria-hidden />
        </IconButton>
      </Tooltip>
      <Tooltip content={t('files.find.previous')}>
        <IconButton
          aria-label={t('files.find.previous')}
          className={styles.button}
          disabled={ranges.length === 0}
          onClick={() => step(-1)}
        >
          <ChevronUp size={14} aria-hidden />
        </IconButton>
      </Tooltip>
      <Tooltip content={t('files.find.next')}>
        <IconButton
          aria-label={t('files.find.next')}
          className={styles.button}
          disabled={ranges.length === 0}
          onClick={() => step(1)}
        >
          <ChevronDown size={14} aria-hidden />
        </IconButton>
      </Tooltip>
      <Tooltip content={t('files.find.close')}>
        <IconButton aria-label={t('files.find.close')} className={styles.button} onClick={onClose}>
          <X size={14} aria-hidden />
        </IconButton>
      </Tooltip>
    </div>
  );
}
