import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { DiffHunk, LineChange } from '../../../shared/files';
import { commands } from '../commands';
import { Button } from '../ui';
import { languageOf } from './languages';
import styles from './FileView.module.css';

/**
 * Above this the text is shown plain: coloring blocks the window. A 320 KB
 * `package-lock.json` (9,000 lines) takes about 50 ms.
 */
const MAX_HIGHLIGHT_CHARS = 1_000_000;

/** First and last line on disk that a bar covers; a deletion sits between two lines. */
function rangeOf(change: LineChange): { start: number; end: number } {
  return change.kind === 'deleted'
    ? { start: change.after, end: change.after + 1 }
    : { start: change.start, end: change.end };
}

/** The pending hunk under a bar: only changes not staged yet can be reverted (D-113). */
function hunkUnder(change: LineChange, hunks: DiffHunk[]): DiffHunk | undefined {
  const { start, end } = rangeOf(change);
  return hunks.find((hunk) => {
    const first = hunk.newStart;
    const last = hunk.newStart + Math.max(hunk.newLines, 1) - 1;
    return first <= end && last >= start;
  });
}

function markLabel(change: LineChange, t: TFunction): string {
  if (change.kind === 'deleted') return t('files.view.deletedAfter', { line: change.after });
  return t(`files.view.${change.kind}Lines`, {
    start: change.start,
    end: change.end,
    count: change.end - change.start + 1,
  });
}

/** What a bar hides: the committed text and a revert of its hunk (D-105, 0.2.5). */
function ChangePopover({
  change,
  hunk,
  path,
  onClose,
}: {
  change: LineChange;
  hunk: DiffHunk | undefined;
  path: string;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const { start } = rangeOf(change);

  useEffect(() => {
    ref.current?.focus();
    function outside(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) onClose();
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={markLabel(change, t)}
      tabIndex={-1}
      className={styles.popover}
      style={{ top: `calc(${start} * 1.6em + 12px)` }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <p className={styles.popoverTitle}>{markLabel(change, t)}</p>
      {change.kind !== 'added' && change.old.length > 0 && (
        <>
          <p className={styles.popoverLabel}>{t('files.view.wasBefore')}</p>
          <pre className={styles.oldText}>{change.old.join('\n')}</pre>
        </>
      )}
      {!hunk && <p className={styles.popoverLabel}>{t('files.view.staged')}</p>}
      <div className={styles.popoverActions}>
        {hunk && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onClose();
              commands.execute('changes.revert', { path, hunk });
            }}
          >
            {t('changes.revertHunk')}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            onClose();
            commands.execute('projectFile.diff', { path });
          }}
        >
          {t('changes.openDiff')}
        </Button>
      </div>
    </div>
  );
}

/** Bars next to the line numbers: what changed since the last commit (D-105). */
function ChangeMarks({
  changes,
  onOpen,
}: {
  changes: LineChange[];
  onOpen(change: LineChange): void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.marks}>
      {changes.map((change) => {
        const label = markLabel(change, t);
        if (change.kind === 'deleted') {
          return (
            <button
              type="button"
              key={`d${change.after}`}
              aria-label={label}
              title={label}
              className={styles.deleted}
              style={{ top: `calc(${change.after} * 1.6em)` }}
              onClick={() => onOpen(change)}
            />
          );
        }
        return (
          <button
            type="button"
            key={`${change.kind}${change.start}`}
            aria-label={label}
            title={label}
            className={styles.mark}
            data-kind={change.kind}
            style={{
              top: `calc(${change.start - 1} * 1.6em)`,
              height: `calc(${change.end - change.start + 1} * 1.6em)`,
            }}
            onClick={() => onOpen(change)}
          />
        );
      })}
    </div>
  );
}

export function Code({
  text,
  path,
  changes,
  hunks = [],
}: {
  text: string;
  path: string;
  changes: LineChange[];
  /** Pending hunks, so a bar can revert its own; without them bars only show old text. */
  hunks?: DiffHunk[];
}) {
  const ref = useRef<HTMLElement>(null);
  // Tied to the bars it came from: a new diff replaces them and closes it.
  const [opened, setOpened] = useState<{ change: LineChange; of: LineChange[] } | null>(null);
  const open = opened?.of === changes ? opened.change : null;
  const close = useCallback(() => setOpened(null), []);
  const lines = text.split('\n').length;

  useEffect(() => {
    const element = ref.current;
    const language = languageOf(path);
    if (!element || !language || text.length > MAX_HIGHLIGHT_CHARS) return;
    // Loaded on demand: the highlighter is a large part of the bundle.
    void import('../session/highlight').then((module) =>
      module.highlightElement(element, language),
    );
  }, [text, path]);

  return (
    <div className={styles.code}>
      <div className={styles.gutter}>
        <pre className={styles.numbers} aria-hidden>
          {Array.from({ length: lines }, (_, index) => index + 1).join('\n')}
        </pre>
        <ChangeMarks changes={changes} onOpen={(change) => setOpened({ change, of: changes })} />
      </div>
      {open && (
        <ChangePopover change={open} hunk={hunkUnder(open, hunks)} path={path} onClose={close} />
      )}
      <pre className={styles.text}>
        {/* The key resets the colored spans when the text changes. */}
        <code key={text} ref={ref}>
          {text}
        </code>
      </pre>
    </div>
  );
}
