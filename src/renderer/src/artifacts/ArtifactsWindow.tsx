import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectArtifact } from '../../../shared/ipc';
import { commands } from '../commands';
import { formatAgo } from '../inspector/format';
import { useMinuteClock } from '../store/agent';
import { useArtifacts } from '../store/artifacts';
import { useSessions } from '../store/session';
import { Button, SectionLabel, Tooltip } from '../ui';
import { ArtifactTile } from './ArtifactTile';
import styles from './ArtifactsWindow.module.css';

/** Older than this, a date says more than a number of days. */
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** How many of the other artifacts show at first and with each "Show more". */
const PAGE = 10;

function ArtifactRow({ artifact, now }: { artifact: ProjectArtifact; now: number }) {
  const { t, i18n } = useTranslation();
  const { url, title, version, sessionId, updatedAt, kind } = artifact;
  const when =
    now - updatedAt < RECENT_MS
      ? (formatAgo(new Date(updatedAt).toISOString(), now, i18n.language) ?? t('artifacts.justNow'))
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(updatedAt);
  const changed = t(version === 1 ? 'artifacts.createdAt' : 'artifacts.updatedAt', { when });
  return (
    <li>
      <ArtifactTile
        url={url}
        title={title}
        version={version}
        facts={[changed, kind].filter(Boolean).join(' · ')}
        madeIn={sessionId}
      />
    </li>
  );
}

/** Artifacts of other projects and of the claude.ai account; closed until asked for (D-169). */
function OtherArtifactsSection({ now }: { now: number }) {
  const { t, i18n } = useTranslation();
  const open = useArtifacts((state) => state.othersOpen);
  const others = useArtifacts((state) => state.others);
  const refreshing = useArtifacts((state) => state.refreshing);
  const error = useArtifacts((state) => state.refreshError);
  const [shown, setShown] = useState(PAGE);
  const artifacts = others?.artifacts ?? [];
  const at = others?.refreshedAt;
  const when =
    at === undefined
      ? null
      : (formatAgo(new Date(at).toISOString(), now, i18n.language) ?? t('artifacts.justNow'));
  const label = t('artifacts.others');

  return (
    <section className={styles.others} aria-label={label}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => commands.execute('artifact.toggleOthers')}
      >
        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
        <SectionLabel as="span">{label}</SectionLabel>
      </button>
      {open && !others && <p className={styles.empty}>{t('common.loading')}</p>}
      {open && others && (
        <>
          <div className={styles.account}>
            <span role="status">
              {refreshing
                ? t('artifacts.refreshing')
                : when
                  ? t('artifacts.refreshedAt', { when })
                  : t('artifacts.neverRefreshed')}
            </span>
            <Tooltip content={t('artifacts.refreshHint')}>
              <Button
                size="sm"
                disabled={refreshing}
                onClick={() => void commands.executeAsync('artifact.refreshAccount')}
              >
                <RefreshCw size={12} aria-hidden />
                {t('artifacts.refresh')}
              </Button>
            </Tooltip>
          </div>
          {error && (
            <p className={styles.error} role="alert">
              {t('artifacts.refreshFailed', { error })}
            </p>
          )}
          {artifacts.length === 0 && <p className={styles.empty}>{t('artifacts.othersEmpty')}</p>}
          {artifacts.length > 0 && (
            <ul className={styles.list} aria-label={label}>
              {artifacts.slice(0, shown).map((artifact) => (
                <ArtifactRow key={artifact.url} artifact={artifact} now={now} />
              ))}
            </ul>
          )}
          {artifacts.length > shown && (
            <Button size="sm" className={styles.more} onClick={() => setShown(shown + PAGE)}>
              {t('artifacts.more', { count: artifacts.length - shown })}
            </Button>
          )}
        </>
      )}
    </section>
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
      <OtherArtifactsSection now={now} />
    </div>
  );
}
