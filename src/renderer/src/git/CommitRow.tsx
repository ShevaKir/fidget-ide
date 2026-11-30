import { useTranslation } from 'react-i18next';
import type { CommitSummary } from '../../../shared/git';
import { commands } from '../commands';
import { formatAgo } from '../inspector/format';
import styles from './CommitRow.module.css';

/**
 * A commit as the Git window and the history tab list it: subject, hash, author, age.
 * A click opens it in a tab (0.3.9).
 */
export function CommitRow({ commit, now }: { commit: CommitSummary; now: number }) {
  const { t, i18n } = useTranslation();
  const ago = formatAgo(commit.date, now, i18n.language) ?? t('git.justNow');
  return (
    <li>
      <button
        type="button"
        className={styles.commit}
        title={`${commit.hash} ${commit.subject}`}
        onClick={() => commands.execute('git.openCommit', { hash: commit.hash })}
      >
        <span className={styles.subject}>{commit.subject}</span>
        <span className={styles.meta}>
          <span className={styles.hash}>{commit.hash}</span>
          <span className={styles.author}>{commit.author}</span>
          <span className={styles.ago}>{ago}</span>
        </span>
      </button>
    </li>
  );
}
