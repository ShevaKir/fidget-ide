import { ExternalLink, FolderOpen } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FileContent, LineChange } from '../../../shared/files';
import { commands } from '../commands';
import { Button, StatusDot } from '../ui';
import styles from './FileView.module.css';
import { useSessionMarks, useTouches } from './useTouches';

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

type Loaded = FileContent | { kind: 'missing' } | null;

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

function Code({ text, path, changes }: { text: string; path: string; changes: LineChange[] }) {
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

/** A project file, read-only (D-105). It rereads itself when the file changes on disk. */
export function FileView({ path }: { path: string }) {
  const { t, i18n } = useTranslation();
  const [content, setContent] = useState<Loaded>(null);
  const [changes, setChanges] = useState<LineChange[]>([]);
  const touches = useTouches();
  const marks = useSessionMarks();

  const load = useCallback(() => {
    window.fidget.readProjectFile(path).then(setContent, () => setContent({ kind: 'missing' }));
    window.fidget.getLineChanges(path).then(
      (lines) => setChanges(lines ?? []),
      () => setChanges([]),
    );
  }, [path]);

  useEffect(() => {
    load();
    return window.fidget.onFilesChanged(({ paths }) => {
      const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (paths.includes(path) || paths.includes(parent)) load();
    });
  }, [path, load]);

  const slash = path.lastIndexOf('/');
  const writer = touches.files.get(path)?.at(-1);
  const mark = writer ? marks[writer] : undefined;
  const size = (bytes: number) =>
    new Intl.NumberFormat(i18n.language, {
      style: 'unit',
      unit: 'kilobyte',
      maximumFractionDigits: 0,
    }).format(bytes / 1024);

  return (
    <div className={styles.view}>
      <div className={styles.body}>
        {content?.kind === 'text' && <Code text={content.text} path={path} changes={changes} />}
        {content && content.kind !== 'text' && (
          <div className={styles.notice}>
            <p>
              {content.kind === 'missing'
                ? t('files.view.missing')
                : t(content.kind === 'binary' ? 'files.view.binary' : 'files.view.tooLarge', {
                    size: size(content.size),
                  })}
            </p>
            {content.kind !== 'missing' && (
              <Button
                variant="primary"
                onClick={() => commands.execute('projectFile.openWithSystem', { path })}
              >
                {t('files.openWithSystem')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className={styles.footer}>
        <span className={styles.path} title={path}>
          {slash > 0 && <span className={styles.folder}>{path.slice(0, slash + 1)}</span>}
          <span className={styles.fileName}>{path.slice(slash + 1)}</span>
        </span>
        <span className={styles.readOnly}>{t('files.view.readOnly')}</span>
        {mark && (
          <span className={styles.changedBy}>
            <StatusDot status={mark.status} />
            {t('files.view.changedBy', { session: mark.title ?? t('session.new') })}
          </span>
        )}
        <span className={styles.grow} />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => commands.execute('projectFile.openWithSystem', { path })}
        >
          <ExternalLink size={12} aria-hidden />
          {t('files.openWithSystem')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => commands.execute('projectFile.reveal', { path })}
        >
          <FolderOpen size={12} aria-hidden />
          {t('files.reveal')}
        </Button>
      </div>
    </div>
  );
}
