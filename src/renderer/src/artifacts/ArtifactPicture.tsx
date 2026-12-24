import { Package } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useArtifacts } from '../store/artifacts';
import styles from './ArtifactPicture.module.css';

interface ArtifactPictureProps {
  url: string;
  title: string;
  deleted?: boolean;
  small?: boolean;
}

/** The top of an artifact's page, or an icon of the same size when there is no picture. */
export function ArtifactPicture({ url, title, deleted = false, small }: ArtifactPictureProps) {
  const { t } = useTranslation();
  const at = useArtifacts((state) => state.snapshots[url]);
  const image = useArtifacts((state) => state.pictures[url]?.image);
  const loadPicture = useArtifacts((state) => state.loadPicture);
  useEffect(() => {
    void loadPicture(url);
  }, [url, at, loadPicture]);

  const className = `${styles.picture} ${small ? styles.small : ''}`;
  if (deleted || !image) {
    return (
      <span className={className} data-deleted={deleted}>
        <Package size={small ? 15 : 20} aria-hidden />
      </span>
    );
  }
  return (
    <button
      type="button"
      className={className}
      aria-label={t('artifacts.openPicture', { title })}
      onClick={() => commands.execute('image.view', { url: image, title })}
    >
      <img src={image} alt="" />
    </button>
  );
}
