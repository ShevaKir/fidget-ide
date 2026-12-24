import { Maximize2, Package } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useArtifacts } from '../store/artifacts';
import { IconButton, Tooltip } from '../ui';
import styles from './ArtifactPicture.module.css';

interface ArtifactPictureProps {
  url: string;
  title: string;
  version?: number | undefined;
  deleted: boolean;
}

/** The top of an artifact's page, or an icon in its place when there is no picture. */
export function ArtifactPicture({ url, title, version, deleted }: ArtifactPictureProps) {
  const { t } = useTranslation();
  const at = useArtifacts((state) => state.snapshots[url]);
  const image = useArtifacts((state) => state.pictures[url]?.image);
  const loadPicture = useArtifacts((state) => state.loadPicture);
  useEffect(() => {
    void loadPicture(url);
  }, [url, at, loadPicture]);

  const shown = deleted ? undefined : image;
  return (
    <div className={styles.picture} data-deleted={deleted}>
      {shown ? <img src={shown} alt="" /> : <Package size={22} aria-hidden />}
      {!deleted && version !== undefined && version > 1 && (
        <span className={styles.version}>{t('artifacts.versionShort', { version })}</span>
      )}
      {shown && (
        <Tooltip content={t('artifacts.enlarge')}>
          <IconButton
            className={styles.enlarge}
            aria-label={t('artifacts.openPicture', { title })}
            onClick={() => commands.execute('image.view', { url: shown, title })}
          >
            <Maximize2 size={12} aria-hidden />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
}
