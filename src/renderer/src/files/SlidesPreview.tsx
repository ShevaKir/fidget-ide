import { PptxRenderer } from 'pptx-browser';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loading } from '../ui';
import styles from './OfficePreview.module.css';

/** Slides render at this width, then scale with the tab. */
const SLIDE_WIDTH_PX = 1600;

/** One slide: drawn when it scrolls near the screen. */
function Slide({
  renderer,
  index,
  label,
}: {
  renderer: PptxRenderer;
  index: number;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);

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
    if (canvas && visible) void renderer.renderSlide(index, canvas, SLIDE_WIDTH_PX).catch(() => {});
  }, [renderer, index, visible]);

  return <canvas ref={canvasRef} className={styles.slide} role="img" aria-label={label} />;
}

type Loaded =
  | { kind: 'deck'; renderer: PptxRenderer; count: number }
  | { kind: 'failed'; reason: string }
  | null;

/**
 * A PowerPoint deck, slide under slide (0.3.3+), drawn on canvas by pptx-browser.
 * Close to the original for text, shapes, pictures and charts; animations do not play.
 */
export function SlidesPreview({ path, version }: { path: string; version: number }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded>(null);

  useEffect(() => {
    let stale = false;
    let renderer: PptxRenderer | null = null;
    void (async () => {
      try {
        const content = await window.fidget.readProjectBinary(path);
        if (content.kind === 'tooLarge') {
          if (!stale) setLoaded({ kind: 'failed', reason: 'tooLarge' });
          return;
        }
        renderer = new PptxRenderer();
        await renderer.load(content.data);
        if (!stale) setLoaded({ kind: 'deck', renderer, count: renderer.slideCount });
      } catch {
        if (!stale) setLoaded({ kind: 'failed', reason: 'broken' });
      }
    })();
    return () => {
      stale = true;
      renderer?.destroy();
    };
  }, [path, version]);

  if (loaded?.kind === 'failed')
    return <p className={styles.notice}>{t(`files.office.${loaded.reason}`)}</p>;
  if (loaded?.kind !== 'deck') return <Loading />;
  return (
    <div className={styles.deck}>
      <p className={styles.count}>{t('files.office.slides', { count: loaded.count })}</p>
      {Array.from({ length: loaded.count }, (_, index) => (
        <Slide
          key={index}
          renderer={loaded.renderer}
          index={index}
          label={t('files.office.slide', { number: index + 1 })}
        />
      ))}
    </div>
  );
}
