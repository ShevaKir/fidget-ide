import { Copy, ExternalLink, Package } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ArtifactItem } from '../../../shared/agent/transcript';
import { commands } from '../commands';
import { useArtifacts } from '../store/artifacts';
import { Button } from '../ui';
import styles from './ArtifactCard.module.css';

/** Says in the stream that the agent put a page on claude.ai (D-169). */
export const ArtifactCard = memo(function ArtifactCard({ item }: { item: ArtifactItem }) {
  const { t } = useTranslation();
  const deleted = useArtifacts((state) => state.deleted.includes(item.url));
  const state = deleted ? 'deleted' : item.updated ? 'updated' : 'created';
  const facts = [
    t(`session.artifact.${state}`),
    !deleted && item.version !== undefined && item.version > 1
      ? t('artifacts.version', { version: item.version })
      : null,
    !deleted && item.private ? t('session.artifact.private') : null,
  ].filter(Boolean);

  return (
    <section
      className={styles.card}
      data-deleted={deleted}
      aria-label={t('session.artifact.card', { title: item.title })}
    >
      <Package size={18} aria-hidden className={styles.icon} />
      <div className={styles.text}>
        <span className={styles.title}>{item.title}</span>
        <span className={styles.facts}>{facts.join(' · ')}</span>
      </div>
      {!deleted && (
        <div className={styles.actions}>
          <Button size="sm" onClick={() => commands.execute('link.open', { url: item.url })}>
            <ExternalLink size={12} aria-hidden />
            {t('artifacts.open')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => commands.execute('text.copy', { text: item.url })}
          >
            <Copy size={12} aria-hidden />
            {t('artifacts.copyLink')}
          </Button>
        </div>
      )}
    </section>
  );
});
