import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineChange } from '../../../shared/files';
import { Button, Segmented } from '../ui';
import { Code } from './CodeView';
import { ModelStage } from './ModelStage';
import type { ModelViewerHandle } from './ModelViewer';
import styles from './ModelPreview.module.css';

/** Waits for the agent to finish a burst of edits before OpenSCAD starts again. */
const RENDER_DELAY_MS = 500;

type Mode = '3d' | 'split' | 'compare';

interface Render {
  data: Uint8Array;
  ms: number;
}

interface ScadPreviewProps {
  path: string;
  text: string;
  changes: LineChange[];
  /** Bumped when the file changes on disk: the model renders again. */
  version: number;
}

/**
 * A `.scad` file rendered by the user's OpenSCAD and shown in 3D (0.3.3). The last
 * good model stays on screen while a new one renders or when the new one fails.
 */
export function ScadPreview({ path, text, changes, version }: ScadPreviewProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>('3d');
  const [wireframe, setWireframe] = useState(false);
  const [current, setCurrent] = useState<Render | null>(null);
  const [before, setBefore] = useState<Render | null>(null);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const viewer = useRef<ModelViewerHandle>(null);
  const currentRef = useRef<Render | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      setRendering(true);
      void window.fidget.renderScad(path).then((result) => {
        if (stale || result.kind === 'cancelled') return;
        setRendering(false);
        setMissing(result.kind === 'missing');
        if (result.kind === 'error') setError(result.message);
        if (result.kind !== 'stl') return;
        setError(null);
        // "Before" is the model on screen until now, so the agent's change is visible.
        if (currentRef.current) setBefore(currentRef.current);
        const next = { data: result.data, ms: result.ms };
        currentRef.current = next;
        setCurrent(next);
      });
    }, RENDER_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [path, version]);

  const seconds = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const note = current && (
    <span>{t('files.model.renderTime', { seconds: seconds.format(current.ms / 1000) })}</span>
  );

  if (missing) {
    return (
      <div className={styles.preview}>
        <p className={styles.notice}>{t('files.model.noOpenscad')}</p>
        <div className={styles.source}>
          <Code text={text} path={path} changes={changes} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.preview}>
      <div className={styles.toolbar}>
        <Segmented<Mode>
          label={t('files.model.mode')}
          value={mode}
          options={[
            { value: '3d', label: t('files.model.modes.3d') },
            { value: 'split', label: t('files.model.modes.split') },
            { value: 'compare', label: t('files.model.modes.compare') },
          ]}
          onChange={setMode}
        />
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={wireframe}
          onClick={() => setWireframe(!wireframe)}
        >
          {t('files.model.wireframe')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => viewer.current?.resetCamera()}>
          {t('files.model.resetCamera')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void window.fidget.openInOpenscad(path)}>
          {t('files.model.openInOpenscad')}
        </Button>
        <span className={styles.grow} />
        {rendering && (
          <span className={styles.status} role="status">
            <LoaderCircle size={12} className={styles.spin} aria-hidden />
            {t('files.model.rendering')}
          </span>
        )}
      </div>
      {error && (
        <pre className={styles.error} role="alert">
          {t(current ? 'files.model.renderFailed' : 'files.model.renderFailedFirst')}
          {'\n'}
          {error}
        </pre>
      )}
      <div className={styles.stages}>
        {mode === 'compare' ? (
          <>
            <div className={styles.split}>
              <span className={styles.splitLabel}>{t('files.model.before')}</span>
              {before ? (
                <ModelStage data={before.data} wireframe={wireframe} />
              ) : (
                <p className={styles.notice}>{t('files.model.noBefore')}</p>
              )}
            </div>
            <div className={styles.split}>
              <span className={styles.splitLabel}>{t('files.model.after')}</span>
              {current && (
                <ModelStage
                  data={current.data}
                  wireframe={wireframe}
                  note={note}
                  viewerRef={viewer}
                />
              )}
            </div>
          </>
        ) : (
          <>
            {current ? (
              <ModelStage
                data={current.data}
                wireframe={wireframe}
                note={note}
                viewerRef={viewer}
              />
            ) : (
              !error && <p className={styles.notice}>{t('files.model.firstRender')}</p>
            )}
            {/* Nothing to show in 3D yet: the source is where the error is. */}
            {(mode === 'split' || (error && !current)) && (
              <div className={styles.source}>
                <Code text={text} path={path} changes={changes} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
