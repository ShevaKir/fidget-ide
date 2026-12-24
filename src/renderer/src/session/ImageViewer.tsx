import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useImageViewer } from '../store/imageViewer';
import { IconButton } from '../ui';
import styles from './ImageViewer.module.css';

/** A picture of the chat as large as the window allows. A click anywhere or Escape closes it. */
export function ImageViewer() {
  const { t } = useTranslation();
  const url = useImageViewer((state) => state.url);
  const title = useImageViewer((state) => state.title);
  const close = useImageViewer((state) => state.close);
  return (
    // modal={false} skips the scroll lock, whose inline <style> the CSP blocks.
    <RadixDialog.Root modal={false} open={url !== null} onOpenChange={(open) => !open && close()}>
      <RadixDialog.Portal>
        <RadixDialog.Content className={styles.viewer} aria-describedby={undefined} onClick={close}>
          <RadixDialog.Title className={styles.title}>
            {title ?? t('session.attachedImage')}
          </RadixDialog.Title>
          {url !== null && <img className={styles.image} src={url} alt="" />}
          <IconButton className={styles.close} aria-label={t('common.close')} onClick={close}>
            <X size={16} aria-hidden />
          </IconButton>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** A small picture in the stream or the prompt that opens the large one. */
export function ImageThumbnail({
  url,
  className,
}: {
  url: string;
  className?: string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={styles.thumbnail}
      aria-label={t('session.openImage')}
      onClick={() => commands.execute('image.view', { url })}
    >
      <img className={className} src={url} alt={t('session.attachedImage')} />
    </button>
  );
}
