import { Minus, MoveHorizontal, Plus } from 'lucide-react';
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { Button, IconButton, Loading, Tooltip } from '../ui';
import styles from './PdfPreview.module.css';

// The worker ships with the app, so the CSP's `'self'` covers it.
GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_SCALE = 0.25;
const MAX_SCALE = 5;
const STEP = 1.2;
/** Gap and padding around pages, for "fit width". */
const PAGE_MARGIN_PX = 48;

type Scale = 'width' | number;

/** One page: drawn when it scrolls near the screen, at the current scale. */
function Page({ page, scale, label }: { page: PDFPageProxy; scale: number; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const viewport = page.getViewport({ scale });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setVisible(true);
      },
      { rootMargin: '600px' },
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;
    const ratio = window.devicePixelRatio;
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    const task = page.render({
      canvas,
      viewport,
      transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    });
    task.promise.catch(() => {
      // Cancelled by a newer scale, or the page could not draw: it stays blank.
    });
    return () => task.cancel();
  }, [page, viewport, visible]);

  return (
    <canvas
      ref={canvasRef}
      className={styles.page}
      aria-label={label}
      role="img"
      style={{ width: viewport.width, height: viewport.height }}
    />
  );
}

/** A PDF, page by page (0.3.3). Loaded only when such a tab opens: pdf.js is large. */
export function PdfPreview({ path, version }: { path: string; version: number }) {
  const { t } = useTranslation();
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PDFPageProxy[]>([]);
  const [failure, setFailure] = useState<'missing' | 'tooLarge' | 'broken' | null>(null);
  const [scale, setScale] = useState<Scale>('width');
  const [width, setWidth] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    void (async () => {
      try {
        const content = await window.fidget.readProjectBinary(path);
        if (content.kind === 'tooLarge') {
          setFailure('tooLarge');
          return;
        }
        // WebAssembly decoders are off: the CSP has no `wasm-unsafe-eval`.
        task = getDocument({ data: content.data, useWasm: false });
        const loaded = await task.promise;
        const all = await Promise.all(
          Array.from({ length: loaded.numPages }, (_, index) => loaded.getPage(index + 1)),
        );
        if (cancelled) return;
        setFailure(null);
        setDocument(loaded);
        setPages(all);
      } catch {
        if (!cancelled) setFailure('broken');
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [path, version]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const observer = new ResizeObserver(() => setWidth(scroll.clientWidth));
    observer.observe(scroll);
    return () => observer.disconnect();
  }, []);

  const firstWidth = pages[0]?.getViewport({ scale: 1 }).width ?? 1;
  const fitScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (width - PAGE_MARGIN_PX) / firstWidth));
  const current = scale === 'width' ? fitScale : scale;

  function zoomBy(factor: number) {
    setScale(Math.min(MAX_SCALE, Math.max(MIN_SCALE, current * factor)));
  }

  if (failure) {
    return (
      <div className={styles.notice}>
        <p>{t(`files.pdf.${failure}`)}</p>
        {failure !== 'missing' && (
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
    <div className={styles.preview}>
      <div className={styles.toolbar}>
        <span className={styles.count}>
          {document && t('files.pdf.pages', { count: document.numPages })}
        </span>
        <IconButton aria-label={t('files.preview.zoomOut')} onClick={() => zoomBy(1 / STEP)}>
          <Minus size={14} aria-hidden />
        </IconButton>
        <Tooltip content={t('files.preview.actualSize')}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('files.preview.actualSize')}
            onClick={() => setScale(1)}
          >
            {t('files.preview.percent', { zoom: Math.round(current * 100) })}
          </Button>
        </Tooltip>
        <IconButton aria-label={t('files.preview.zoomIn')} onClick={() => zoomBy(STEP)}>
          <Plus size={14} aria-hidden />
        </IconButton>
        <Tooltip content={t('files.pdf.fitWidth')}>
          <IconButton aria-label={t('files.pdf.fitWidth')} onClick={() => setScale('width')}>
            <MoveHorizontal size={14} aria-hidden />
          </IconButton>
        </Tooltip>
      </div>
      {!document && <Loading />}
      <div ref={scrollRef} className={styles.scroll}>
        {width > 0 &&
          pages.map((page, index) => (
            <Page
              key={index}
              page={page}
              scale={current}
              label={t('files.pdf.page', { number: index + 1 })}
            />
          ))}
      </div>
    </div>
  );
}
