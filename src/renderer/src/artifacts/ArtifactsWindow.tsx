import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectArtifact } from '../../../shared/ipc';
import { formatAgo } from '../inspector/format';
import { useMinuteClock } from '../store/agent';
import { useArtifacts } from '../store/artifacts';
import { useSessions } from '../store/session';
import { SectionLabel } from '../ui';
import { ArtifactTile } from './ArtifactTile';
import styles from './ArtifactsWindow.module.css';

/** Older than this, a date says more than a number of days. */
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

function ArtifactRow({ artifact, now }: { artifact: ProjectArtifact; now: number }) {
  const { t, i18n } = useTranslation();
  const { url, title, version, sessionId, updatedAt } = artifact;
  const when =
    now - updatedAt < RECENT_MS
      ? (formatAgo(new Date(updatedAt).toISOString(), now, i18n.language) ?? t('artifacts.justNow'))
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(updatedAt);
  return (
    <li>
      <ArtifactTile
        url={url}
        title={title}
        version={version}
        facts={t(version === 1 ? 'artifacts.createdAt' : 'artifacts.updatedAt', { when })}
        madeIn={sessionId}
      />
    </li>
  );
}

/** Pages on claude.ai that sessions of this project made (D-169). */
export function ArtifactsWindow() {
  const { t } = useTranslation();
  const artifacts = useArtifacts((state) => state.artifacts);
  const loaded = useArtifacts((state) => state.loaded);
  const refresh = useArtifacts((state) => state.refresh);
  const now = useMinuteClock();

  useEffect(() => {
    // A session in a terminal may have made one since the project was opened.
    void refresh();
    void useSessions.getState().refreshHistory();
  }, [refresh]);

  return (
    <div className={styles.window}>
      <SectionLabel>{t('artifacts.project')}</SectionLabel>
      {loaded && artifacts.length === 0 && <p className={styles.empty}>{t('artifacts.empty')}</p>}
      {artifacts.length > 0 && (
        <ul className={styles.list} aria-label={t('artifacts.project')}>
          {artifacts.map((artifact) => (
            <ArtifactRow key={artifact.url} artifact={artifact} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
