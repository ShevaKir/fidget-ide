import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ArtifactItem } from '../../../shared/agent/transcript';
import { ArtifactTile } from '../artifacts/ArtifactTile';
import { useArtifacts } from '../store/artifacts';

interface ArtifactCardProps {
  item: ArtifactItem;
  sessionId: string;
}

/** Says in the stream that the agent put a page on claude.ai (D-169). */
export const ArtifactCard = memo(function ArtifactCard({ item, sessionId }: ArtifactCardProps) {
  const { t } = useTranslation();
  const deleted = useArtifacts((state) => state.deleted.includes(item.url));
  const state = deleted ? 'deleted' : item.updated ? 'updated' : 'created';
  const facts = [
    t(`session.artifact.${state}`),
    !deleted && item.private ? t('session.artifact.private') : null,
  ].filter(Boolean);

  return (
    <section aria-label={t('session.artifact.card', { title: item.title })}>
      <ArtifactTile
        url={item.url}
        title={item.title}
        version={item.version}
        facts={facts.join(' · ')}
        addTo={sessionId}
        deleted={deleted}
        wide
      />
    </section>
  );
});
