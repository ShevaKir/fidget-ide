import { Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type WheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImageContent } from '../../../shared/files';
import { commands } from '../commands';
import { Button, IconButton, Loading, Tooltip } from '../ui';
import styles from './ImagePreview.module.css';

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 32;
const STEP = 1.25;

/** `fit` scales the image down to the tab and never up; a number is a fixed scale. */
type Zoom = 'fit' | number;

interface ImagePreviewProps {
  path: string;
  /** Bumped when the file changes on disk. */
  version: number;
  onInfo(info: string | null): void;
}

export function ImagePreview({ path, version, onInfo }: ImagePreviewProps) {
  const { t, i18n } = useTranslation();
  const [image, setImage] = useState<ImageContent | { kind: 'missing' } | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [fitScale, setFitScale] = useState(1);
  const [failed, setFailed] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.fidget.readProjectImage(path).then(setImage, () => setImage({ kind: 'missing' }));
  }, [path, version]);

  // The scale "fit" means now, so + and − continue from what is on screen.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !natural) return;
    const measure = () => {
      const scale = Math.min(
        1,
        (frame.clientWidth - 32) / natural.width,
        (frame.clientHeight - 32) / natural.height,
      );
      setFitScale(Math.max(MIN_ZOOM, scale));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [natural]);

  const scale = zoom === 'fit' ? fitScale : zoom;

  useEffect(() => {
    if (!natural || image?.kind !== 'image') {
      onInfo(null);
      return;
    }
    const size = new Intl.NumberFormat(i18n.language, {
      style: 'unit',
      unit: 'kilobyte',
      maximumFractionDigits: 0,
    }).format(image.size / 1024);
    onInfo(t('files.preview.imageInfo', { width: natural.width, height: natural.height, size }));
  }, [natural, image, onInfo, t, i18n.language]);

  function zoomBy(factor: number) {
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale * factor)));
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    // A trackpad pinch arrives as a wheel event with Ctrl held.
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? STEP : 1 / STEP);
  }

  if (image?.kind === 'missing') return <p className={styles.notice}>{t('files.view.missing')}</p>;
  if (image?.kind === 'tooLarge') {
    return (
      <div className={styles.notice}>
        <p>{t('files.preview.imageTooLarge')}</p>
        <Button
          variant="primary"
          onClick={() => commands.execute('projectFile.openWithSystem', { path })}
        >
          {t('files.openWithSystem')}
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.preview}>
      <div className={styles.tools} role="toolbar" aria-label={t('files.preview.zoom')}>
        <IconButton aria-label={t('files.preview.zoomOut')} onClick={() => zoomBy(1 / STEP)}>
          <Minus size={14} aria-hidden />
        </IconButton>
        <Tooltip content={t('files.preview.actualSize')}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('files.preview.actualSize')}
            onClick={() => setZoom(1)}
          >
            {t('files.preview.percent', { zoom: Math.round(scale * 100) })}
          </Button>
        </Tooltip>
        <IconButton aria-label={t('files.preview.zoomIn')} onClick={() => zoomBy(STEP)}>
          <Plus size={14} aria-hidden />
        </IconButton>
        <IconButton aria-label={t('files.preview.fit')} onClick={() => setZoom('fit')}>
          <Maximize size={13} aria-hidden />
        </IconButton>
      </div>
      {(image === null || (image.kind === 'image' && !natural && !failed)) && <Loading />}
      <div ref={frameRef} className={styles.frame} onWheel={handleWheel}>
        {image?.kind === 'image' && (
          <img
            className={styles.image}
            src={image.url}
            alt={path.split('/').pop() ?? path}
            draggable={false}
            style={
              natural
                ? { width: natural.width * scale, height: natural.height * scale }
                : { visibility: 'hidden' }
            }
            onError={() => setFailed(true)}
            onLoad={(event) => {
              setFailed(false);
              setNatural({
                // An SVG without a size reports 0; it then gets a usable default.
                width: event.currentTarget.naturalWidth || 300,
                height: event.currentTarget.naturalHeight || 150,
              });
            }}
          />
        )}
      </div>
    </div>
  );
}
