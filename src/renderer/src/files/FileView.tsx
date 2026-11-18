import { ExternalLink, FolderOpen } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FileContent, LineChange } from '../../../shared/files';
import { commands } from '../commands';
import { Button, IconButton, Segmented, StatusDot, Tooltip } from '../ui';
import { Code } from './CodeView';
import { ImagePreview } from './ImagePreview';
import { MarkdownPreview } from './MarkdownPreview';
import { formatJson, hasSource, hasSourceSwitch, previewKind } from './preview';
import { TablePreview } from './TablePreview';
import styles from './FileView.module.css';
import { useSessionMarks, useTouches } from './useTouches';
type Loaded = FileContent | { kind: 'missing' } | null;

// Heavy panels load only when such a tab opens: pdf.js and three.js are large.
const PdfPreview = lazy(() =>
  import('./PdfPreview').then((module) => ({ default: module.PdfPreview })),
);
const ModelPreview = lazy(() =>
  import('./ModelPreview').then((module) => ({ default: module.ModelPreview })),
);
const DocumentPreview = lazy(() =>
  import('./DocumentPreview').then((module) => ({ default: module.DocumentPreview })),
);
const SheetPreview = lazy(() =>
  import('./SheetPreview').then((module) => ({ default: module.SheetPreview })),
);
const SlidesPreview = lazy(() =>
  import('./SlidesPreview').then((module) => ({ default: module.SlidesPreview })),
);
const ScadPreview = lazy(() =>
  import('./ScadPreview').then((module) => ({ default: module.ScadPreview })),
);

type Mode = 'preview' | 'source';

/**
 * A project file, read-only (D-105). Pictures, Markdown, tables and JSON have a preview
 * next to their source (0.3.2). It rereads itself when the file changes on disk.
 */
export function FileView({ path }: { path: string }) {
  const { t, i18n } = useTranslation();
  const kind = previewKind(path);
  const [mode, setMode] = useState<Mode>('preview');
  const [content, setContent] = useState<Loaded>(null);
  const [changes, setChanges] = useState<LineChange[]>([]);
  const [version, setVersion] = useState(0);
  const [info, setInfo] = useState<string | null>(null);
  const touches = useTouches();
  const marks = useSessionMarks();
  const needsText = kind !== 'image' || hasSource(path);

  const load = useCallback(() => {
    if (needsText) {
      window.fidget.readProjectFile(path).then(setContent, () => setContent({ kind: 'missing' }));
    }
    window.fidget.getLineChanges(path).then(
      (lines) => setChanges(lines ?? []),
      () => setChanges([]),
    );
  }, [path, needsText]);

  useEffect(() => {
    load();
    return window.fidget.onFilesChanged(({ paths }) => {
      const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (!paths.includes(path) && !paths.includes(parent)) return;
      setVersion((value) => value + 1);
      load();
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
  const preview = kind !== null && mode === 'preview';
  const text = content?.kind === 'text' ? content.text : null;

  function body() {
    if (preview && kind === 'image') {
      return <ImagePreview path={path} version={version} onInfo={setInfo} />;
    }
    if (kind === 'pdf') return <PdfPreview path={path} version={version} />;
    if (kind === 'model') return <ModelPreview path={path} version={version} />;
    if (kind === 'document') return <DocumentPreview path={path} version={version} />;
    if (kind === 'sheet') return <SheetPreview path={path} version={version} />;
    if (kind === 'slides') return <SlidesPreview path={path} version={version} />;
    if (kind === 'scad' && text !== null) {
      return <ScadPreview path={path} text={text} changes={changes} version={version} />;
    }
    if (text !== null) {
      if (preview && kind === 'markdown') return <MarkdownPreview path={path} text={text} />;
      if (preview && kind === 'table') return <TablePreview path={path} text={text} />;
      if (preview && kind === 'json') {
        // Re-indented lines no longer match git's numbers, so the bars stay with the source.
        const formatted = formatJson(text);
        if (formatted !== null && formatted !== text.trimEnd()) {
          return <Code text={formatted} path={path} changes={[]} />;
        }
      }
      return <Code text={text} path={path} changes={changes} />;
    }
    if (!content || content.kind === 'text') return null;
    return (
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
    );
  }

  return (
    <div className={styles.view}>
      <div className={styles.body}>
        <Suspense>{body()}</Suspense>
      </div>
      <div className={styles.footer}>
        <span className={styles.path} title={path}>
          {slash > 0 && <span className={styles.folder}>{path.slice(0, slash + 1)}</span>}
          <span className={styles.fileName}>{path.slice(slash + 1)}</span>
        </span>
        <span className={styles.readOnly}>{t('files.view.readOnly')}</span>
        {preview && kind === 'image' && info && <span className={styles.info}>{info}</span>}
        {mark && (
          <span className={styles.changedBy}>
            <StatusDot status={mark.status} />
            {t('files.view.changedBy', { session: mark.title ?? t('session.new') })}
          </span>
        )}
        <span className={styles.grow} />
        {hasSourceSwitch(path) && (
          <Segmented<Mode>
            label={t('files.preview.mode')}
            value={mode}
            options={[
              { value: 'preview', label: t(`files.preview.kind.${kind}`) },
              { value: 'source', label: t('files.preview.source') },
            ]}
            onChange={setMode}
          />
        )}
        <Tooltip content={t('files.openWithSystem')}>
          <IconButton
            aria-label={t('files.openWithSystem')}
            onClick={() => commands.execute('projectFile.openWithSystem', { path })}
          >
            <ExternalLink size={13} aria-hidden />
          </IconButton>
        </Tooltip>
        <Tooltip content={t('files.reveal')}>
          <IconButton
            aria-label={t('files.reveal')}
            onClick={() => commands.execute('projectFile.reveal', { path })}
          >
            <FolderOpen size={13} aria-hidden />
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
}
