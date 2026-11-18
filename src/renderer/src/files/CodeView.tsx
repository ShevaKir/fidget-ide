import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineChange } from '../../../shared/files';
import styles from './FileView.module.css';

/**
 * Above this the text is shown plain: coloring blocks the window. A 320 KB
 * `package-lock.json` (9,000 lines) takes about 50 ms.
 */
const MAX_HIGHLIGHT_CHARS = 1_000_000;

const languageByExtension: Record<string, string> = {
  bash: 'bash',
  cjs: 'javascript',
  css: 'css',
  diff: 'diff',
  go: 'go',
  htm: 'html',
  html: 'html',
  js: 'javascript',
  json: 'json',
  jsx: 'jsx',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
  py: 'python',
  rs: 'rust',
  sh: 'bash',
  sql: 'sql',
  ts: 'typescript',
  tsx: 'tsx',
  yaml: 'yaml',
  yml: 'yaml',
  zsh: 'bash',
};

function languageOf(path: string): string | undefined {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? languageByExtension[name.slice(dot + 1).toLowerCase()] : undefined;
}

/** Bars next to the line numbers: what changed since the last commit (D-105). */
function ChangeMarks({ changes }: { changes: LineChange[] }) {
  const { t } = useTranslation();
  return (
    <div className={styles.marks}>
      {changes.map((change) => {
        if (change.kind === 'deleted') {
          const label = t('files.view.deletedAfter', { line: change.after });
          return (
            <span
              key={`d${change.after}`}
              role="img"
              aria-label={label}
              title={label}
              className={styles.deleted}
              style={{ top: `calc(${change.after} * 1.6em)` }}
            />
          );
        }
        const label = t(`files.view.${change.kind}Lines`, {
          start: change.start,
          end: change.end,
          count: change.end - change.start + 1,
        });
        return (
          <span
            key={`${change.kind}${change.start}`}
            role="img"
            aria-label={label}
            title={label}
            className={styles.mark}
            data-kind={change.kind}
            style={{
              top: `calc(${change.start - 1} * 1.6em)`,
              height: `calc(${change.end - change.start + 1} * 1.6em)`,
            }}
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
}: {
  text: string;
  path: string;
  changes: LineChange[];
}) {
  const ref = useRef<HTMLElement>(null);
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
        <ChangeMarks changes={changes} />
      </div>
      <pre className={styles.text}>
        {/* The key resets the colored spans when the text changes. */}
        <code key={text} ref={ref}>
          {text}
        </code>
      </pre>
    </div>
  );
}
