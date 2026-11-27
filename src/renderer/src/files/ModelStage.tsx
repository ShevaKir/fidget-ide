import { Minus, Plus } from 'lucide-react';
import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, Loading } from '../ui';
import styles from './ModelStage.module.css';
import type { ModelFormat } from './modelLoaders';
import { ModelViewer, type ModelInfo, type ModelViewerHandle } from './ModelViewer';

const ZOOM_STEP = 1.25;
/** Parsing a model this big holds the page, so the spinner shows before it starts. */
const BIG_MODEL_BYTES = 1_000_000;

interface ModelStageProps {
  data: Uint8Array;
  /** STL unless said otherwise: OpenSCAD renders to STL. */
  format?: ModelFormat;
  wireframe: boolean;
  /** Extra lines under the size, such as how long OpenSCAD took. */
  note?: ReactNode;
  /** Gives the parent the camera, for its own "reset camera" button. */
  viewerRef?: Ref<ModelViewerHandle>;
}

/** A model with its size, triangle count, zoom buttons and a hint on the mouse. */
export function ModelStage({ data, format = 'stl', wireframe, note, viewerRef }: ModelStageProps) {
  const { t, i18n } = useTranslation();
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [broken, setBroken] = useState(false);
  const [ready, setReady] = useState(false);
  const ownRef = useRef<ModelViewerHandle>(null);
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });

  // The parent's "reset camera" reaches the viewer through this stage.
  useImperativeHandle(viewerRef, () => ({
    resetCamera: () => ownRef.current?.resetCamera(),
    zoom: (factor) => ownRef.current?.zoom(factor),
  }));

  if (broken) return <p className={styles.broken}>{t('files.model.broken')}</p>;

  return (
    <div className={styles.stage}>
      <ModelViewer
        ref={ownRef}
        data={data}
        format={format}
        wireframe={wireframe}
        onInfo={(next) => {
          setInfo(next);
          setReady(true);
        }}
        onError={() => setBroken(true)}
      />
      {!ready && <Loading immediate={data.byteLength > BIG_MODEL_BYTES} />}
      <div className={styles.info}>
        {info && (
          <>
            <span>
              {t('files.model.size', {
                x: number.format(info.size.x),
                y: number.format(info.size.y),
                z: number.format(info.size.z),
              })}
            </span>
            <span>{t('files.model.triangles', { count: info.triangles })}</span>
          </>
        )}
        {note}
      </div>
      <div className={styles.zoom}>
        <IconButton
          aria-label={t('files.preview.zoomIn')}
          onClick={() => ownRef.current?.zoom(ZOOM_STEP)}
        >
          <Plus size={14} aria-hidden />
        </IconButton>
        <IconButton
          aria-label={t('files.preview.zoomOut')}
          onClick={() => ownRef.current?.zoom(1 / ZOOM_STEP)}
        >
          <Minus size={14} aria-hidden />
        </IconButton>
      </div>
      <p className={styles.hint}>{t('files.model.hint')}</p>
    </div>
  );
}
