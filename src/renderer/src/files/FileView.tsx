import { ExternalLink, FolderOpen } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiffHunk, FileContent, LineChange } from '../../../shared/files';
import { commands } from '../commands';
import { useTree } from '../store/tree';
import { Button, IconButton, Loading, Segmented, TabToolbar, Tooltip } from '../ui';
import { Code } from './CodeView';
import { DiffView } from './DiffView';
import { FindBar } from './FindBar';
import { ImagePreview } from './ImagePreview';
import { MarkdownPreview } from './MarkdownPreview';
import { formatJson, hasDiff, hasSource, hasSourceSwitch, previewKind } from './preview';
import { indexStatus, statusOf } from './status';
import { TablePreview } from './TablePreview';
import styles from './FileView.module.css';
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

type Mode = 'preview' | 'source' | 'diff';
type DiffLayout = 'sideBySide' | 'unified';

/**
 * A project file, read-only (D-105). Pictures, Markdown, tables and JSON have a preview
 * next to their source (0.3.2). It rereads itself when the file changes on disk.
 */
export function FileView({ path }: { path: string }) {
  const { t, i18n } = useTranslation();
  const kind = previewKind(path);
  const git = useTree((state) => state.git);
  const gitStatus = useMemo(() => statusOf(indexStatus(git), path, 'file'), [git, path]);
  const canDiff = gitStatus !== undefined && hasDiff(path);
  // A file with uncommitted edits opens on its diff, whoever made them; the file itself is
  // one click away (D-105, D-144). The choice waits for the view's own first diff of the
  // file, then holds: later edits do not switch a view the user is reading. The Changes
  // window asks for the diff through the tree store.
  const [chosen, setMode] = useState<Mode | null>(() =>
    useTree.getState().diffRequest === path ? 'diff' : null,
  );
  const mode: Mode = chosen ?? 'preview';

  useEffect(() => {
    if (useTree.getState().diffRequest === path) useTree.setState({ diffRequest: null });
    // A view that is already open switches when the request comes.
    return useTree.subscribe((state) => {
      if (state.diffRequest !== path) return;
      setMode('diff');
      useTree.setState({ diffRequest: null });
    });
  }, [path]);
  const [diffLayout, setDiffLayout] = useState<DiffLayout>('sideBySide');
  const [content, setContent] = useState<Loaded>(null);
  const [changes, setChanges] = useState<LineChange[]>([]);
  const [hunks, setHunks] = useState<DiffHunk[]>([]);
  const [version, setVersion] = useState(0);
  const [info, setInfo] = useState<string | null>(null);
  const needsText = kind !== 'image' || hasSource(path);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Find in the file (Cmd/Ctrl+F): a count of requests since the view opened, 0 for closed.
  const [finding, setFinding] = useState(0);
  const [diffFind, setDiffFind] = useState(0);

  const load = useCallback(() => {
    if (needsText) {
      window.fidget.readProjectFile(path).then(setContent, () => setContent({ kind: 'missing' }));
    }
    window.fidget.getLineChanges(path).then(
      (lines) => setChanges(lines ?? []),
      () => setChanges([]),
    );
    if (needsText) {
      window.fidget.getPendingHunks(path).then(
        (pending) => {
          setHunks(pending ?? []);
          const edited = (pending?.length ?? 0) > 0 && hasDiff(path);
          setMode((current) => current ?? (edited ? 'diff' : 'preview'));
        },
        () => {
          setHunks([]);
          setMode((current) => current ?? 'preview');
        },
      );
    }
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

  const size = (bytes: number) =>
    new Intl.NumberFormat(i18n.language, {
      style: 'unit',
      unit: 'kilobyte',
      maximumFractionDigits: 0,
    }).format(bytes / 1024);
  // Back to the file once the diff is gone, after a commit or a revert.
  const shownMode: Mode = mode === 'diff' && !canDiff ? 'preview' : mode;
  const preview = kind !== null && shownMode === 'preview';

  useEffect(() => {
    const showing = shownMode === 'diff';
    useTree.setState((state) => ({ diffShown: { ...state.diffShown, [path]: showing } }));
    return () =>
      useTree.setState((state) => ({ diffShown: { ...state.diffShown, [path]: false } }));
  }, [path, shownMode]);
  // Monaco has its own find in the diff; elsewhere the bar searches the view's text.
  const inDiff = shownMode === 'diff';
  useEffect(
    () =>
      useTree.subscribe((state, previous) => {
        if (state.findRequest === previous.findRequest) return;
        if (inDiff) setDiffFind((value) => value + 1);
        else setFinding((value) => value + 1);
      }),
    [inDiff],
  );
  const text = content?.kind === 'text' ? content.text : null;
  const modes: { value: Mode; label: string }[] = [
    {
      value: 'preview',
      label: kind !== null ? t(`files.preview.kind.${kind}`) : t('files.preview.source'),
    },
    ...(hasSourceSwitch(path)
      ? [{ value: 'source' as const, label: t('files.preview.source') }]
      : []),
    ...(canDiff ? [{ value: 'diff' as const, label: t('files.preview.diff') }] : []),
  ];

  function body() {
    if (chosen === null && needsText) return <Loading />;
    if (shownMode === 'diff') {
      return (
        <DiffView
          path={path}
          version={version}
          sideBySide={diffLayout === 'sideBySide'}
          findRequest={diffFind}
        />
      );
    }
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
      return <Code text={text} path={path} changes={changes} hunks={hunks} />;
    }
    if (!content) return needsText ? <Loading /> : null;
    if (content.kind === 'text') return null;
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
      {(chosen !== null || !needsText) && (shownMode === 'diff' || modes.length > 1) && (
        <TabToolbar label={path.slice(slash + 1)}>
          {shownMode === 'diff' && (
            <Segmented<DiffLayout>
              label={t('files.diff.layout')}
              value={diffLayout}
              options={[
                { value: 'sideBySide', label: t('files.diff.sideBySide') },
                { value: 'unified', label: t('files.diff.unified') },
              ]}
              onChange={setDiffLayout}
            />
          )}
          {modes.length > 1 && (
            <Segmented<Mode>
              label={t('files.preview.mode')}
              value={shownMode}
              options={modes}
              onChange={setMode}
            />
          )}
        </TabToolbar>
      )}
      <div className={styles.stage}>
        {finding > 0 && !inDiff && (
          <FindBar root={bodyRef} focusRequest={finding} onClose={() => setFinding(0)} />
        )}
        <div ref={bodyRef} className={styles.body}>
          <Suspense fallback={<Loading />}>{body()}</Suspense>
        </div>
      </div>
      <div className={styles.footer}>
        <span className={styles.path} title={path}>
          {slash > 0 && <span className={styles.folder}>{path.slice(0, slash + 1)}</span>}
          <span className={styles.fileName}>{path.slice(slash + 1)}</span>
        </span>
        <span className={styles.readOnly}>{t('files.view.readOnly')}</span>
        {preview && kind === 'image' && info && <span className={styles.info}>{info}</span>}
        <span className={styles.tools}>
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
        </span>
      </div>
    </div>
  );
}
