import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HISTORY_PAGE, type CommitSummary } from '../../../shared/git';
import { useMinuteClock } from '../store/agent';
import { useGit } from '../store/git';
import { Button } from '../ui';
import { CommitRow } from './CommitRow';
import styles from './HistoryView.module.css';

/** The git log from HEAD, a page at a time (D-123). The graph comes in v1.1. */
export function HistoryView() {
  const { t } = useTranslation();
  const now = useMinuteClock();
  const state = useGit((store) => store.state);
  const [commits, setCommits] = useState<CommitSummary[] | null>(null);
  const [more, setMore] = useState(false);

  // A commit, pull or checkout changes the git state; the list starts again from HEAD.
  useEffect(() => {
    let live = true;
    void window.fidget
      .getGitHistory(0)
      .catch(() => [])
      .then((page) => {
        if (!live) return;
        setCommits(page);
        setMore(page.length === HISTORY_PAGE);
      });
    return () => {
      live = false;
    };
  }, [state]);

  async function showMore(skip: number) {
    const page = await window.fidget.getGitHistory(skip).catch(() => []);
    setCommits((shown) => [...(shown ?? []), ...page]);
    setMore(page.length === HISTORY_PAGE);
  }

  return (
    <div className={styles.view}>
      <h2 className={styles.title}>{t('git.history.title')}</h2>
      {commits?.length === 0 && <p className={styles.note}>{t('git.noCommits')}</p>}
      {commits && commits.length > 0 && (
        <ul className={styles.list} aria-label={t('git.history.title')}>
          {commits.map((commit) => (
            <CommitRow key={commit.hash} commit={commit} now={now} />
          ))}
        </ul>
      )}
      {more && commits && (
        <Button size="sm" className={styles.more} onClick={() => void showMore(commits.length)}>
          {t('git.history.more')}
        </Button>
      )}
    </div>
  );
}
