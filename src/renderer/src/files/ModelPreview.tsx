import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BinaryContent } from '../../../shared/files';
import { Button, Loading } from '../ui';
import type { ModelFormat } from './modelLoaders';
import { ModelStage } from './ModelStage';
import { extensionOf } from './preview';
import type { ModelViewerHandle } from './ModelViewer';
import styles from './ModelPreview.module.css';

/** A 3D model: STL, OBJ, 3MF, PLY or self-contained glTF (0.3.3). Loaded only when such a tab opens: three.js is large. */
export function ModelPreview({ path, version }: { path: string; version: number }) {
  const { t } = useTranslation();
  const [content, setContent] = useState<BinaryContent | { kind: 'missing' } | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const viewer = useRef<ModelViewerHandle>(null);

  useEffect(() => {
    window.fidget.readProjectBinary(path).then(setContent, () => setContent({ kind: 'missing' }));
  }, [path, version]);

  if (content?.kind === 'missing')
    return <p className={styles.notice}>{t('files.view.missing')}</p>;
  if (content?.kind === 'tooLarge') {
    return <p className={styles.notice}>{t('files.model.tooLarge')}</p>;
  }

  return (
    <div className={styles.preview}>
      <div className={styles.toolbar}>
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
      </div>
      <div className={styles.stages}>
        {content === null && <Loading />}
        {content?.kind === 'binary' && (
          <ModelStage
            data={content.data}
            format={extensionOf(path) as ModelFormat}
            wireframe={wireframe}
            viewerRef={viewer}
          />
        )}
      </div>
    </div>
  );
}
