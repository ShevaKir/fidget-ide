import { fileIconUrl, folderIconUrl } from './fileIcons';
import styles from './FileIcon.module.css';

interface FileIconProps {
  name: string;
  kind: 'file' | 'folder';
  open?: boolean;
}

/** Decorative: the name next to it says what the file is. */
export function FileIcon({ name, kind, open = false }: FileIconProps) {
  const src = kind === 'folder' ? folderIconUrl(name, open) : fileIconUrl(name);
  return <img className={styles.icon} src={src} alt="" aria-hidden draggable={false} />;
}
