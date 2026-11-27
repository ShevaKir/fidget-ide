import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommitSummary, Repository } from '../../../shared/git';
import { commands } from '../commands';
import { useMinuteClock } from '../store/agent';
import { useGit } from '../store/git';
import { Button, IconButton, SectionLabel, Switch, Textarea, Input, Tooltip } from '../ui';
import { CommitRow } from './CommitRow';
import styles from './GitWindow.module.css';

/** Commits that push or pull would move; collapsible, open by default. */
function CommitGroup({
  label,
  count,
  commits,
  now,
}: {
  label: string;
  count: number;
  commits: CommitSummary[];
  now: number;
}) {
  const [open, setOpen] = useState(true);
  if (commits.length === 0) return null;
  return (
    <section className={styles.group} aria-label={label}>
      <button
        type="button"
        className={styles.groupHeader}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
        {label}
        <span className={styles.groupCount}>{count}</span>
      </button>
      {open && (
        <ul className={styles.commits} aria-label={label}>
          {commits.map((commit) => (
            <CommitRow key={commit.hash} commit={commit} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * A control panel (D-123): the branch, push and pull with the commits they would move.
 * The whole history is a tab in the center.
 */
function RepositoryView({ repository }: { repository: Repository }) {
  const { t } = useTranslation();
  const now = useMinuteClock();
  const running = useGit((state) => state.running);
  const { branch, upstream, ahead, behind, remotes, hasCommits, outgoing, incoming } = repository;
  const canPush = branch !== null && remotes.length > 0;
  const target = remotes.includes('origin') ? 'origin' : remotes[0];

  return (
    <>
      <div className={styles.branch}>
        <GitBranch size={14} aria-hidden className={styles.branchIcon} />
        <span className={styles.branchName}>{branch ?? t('git.detached')}</span>
        {upstream && <span className={styles.upstream}>{upstream}</span>}
      </div>
      <div className={styles.actions}>
        <Button
          size="sm"
          disabled={!upstream || running !== null}
          aria-busy={running === 'pull'}
          onClick={() => commands.execute('git.pull')}
        >
          <ArrowDown size={13} aria-hidden />
          {t('git.pull', { count: behind })}
        </Button>
        <Button
          size="sm"
          variant={ahead > 0 || (canPush && !upstream) ? 'primary' : 'outline'}
          disabled={!canPush || running !== null}
          aria-busy={running === 'push'}
          onClick={() => commands.execute('git.push')}
        >
          <ArrowUp size={13} aria-hidden />
          {t('git.push', { count: ahead })}
        </Button>
        <Tooltip content={t('git.fetch')}>
          <IconButton
            aria-label={t('git.fetch')}
            aria-busy={running === 'fetch'}
            disabled={remotes.length === 0 || running !== null}
            onClick={() => commands.execute('git.fetch')}
          >
            <RefreshCw
              size={13}
              aria-hidden
              className={running === 'fetch' ? styles.spin : undefined}
            />
          </IconButton>
        </Tooltip>
      </div>
      {remotes.length === 0 && <p className={styles.note}>{t('git.noRemote')}</p>}
      {remotes.length > 0 && branch && !upstream && (
        <p className={styles.note}>{t('git.notPublished', { remote: target })}</p>
      )}
      {running && running !== 'init' && (
        <p className={styles.note} role="status">
          {t(`git.running.${running}`)}
        </p>
      )}
      {!hasCommits && <p className={styles.note}>{t('git.noCommits')}</p>}
      <CommitGroup
        label={t('git.outgoing')}
        count={Math.max(ahead, outgoing.length)}
        commits={outgoing}
        now={now}
      />
      <CommitGroup label={t('git.incoming')} count={behind} commits={incoming} now={now} />
      {hasCommits && (
        <Button
          variant="ghost"
          size="sm"
          className={styles.history}
          onClick={() => commands.execute('git.openHistory')}
        >
          <History size={13} aria-hidden />
          {t('git.history.open')}
        </Button>
      )}
    </>
  );
}

/** `git init` for a folder outside any repository, with a `.gitignore` the agent can write. */
function InitForm() {
  const { t } = useTranslation();
  const form = useGit((state) => state.form);
  const writing = useGit((state) => state.writingGitignore);
  const running = useGit((state) => state.running);
  const branchId = useId();
  const gitignoreId = useId();

  useEffect(() => {
    void useGit.getState().loadForm();
  }, []);

  if (!form) return null;
  const set = useGit.getState().setForm;
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        commands.execute('git.init', { firstCommitMessage: t('git.init.firstCommitMessage') });
      }}
    >
      <p className={styles.lead}>{t('git.init.lead')}</p>
      <label className={styles.label} htmlFor={branchId}>
        {t('git.init.branch')}
      </label>
      <Input
        id={branchId}
        className={styles.input}
        value={form.branch}
        spellCheck={false}
        onChange={(event) => set({ branch: event.target.value })}
      />
      <label className={styles.label} htmlFor={gitignoreId}>
        {t('git.init.gitignore')}
      </label>
      <div className={styles.gitignoreBox}>
        <Textarea
          id={gitignoreId}
          className={styles.gitignore}
          rows={8}
          spellCheck={false}
          placeholder={t(writing ? 'git.init.writingGitignore' : 'git.init.gitignoreEmpty')}
          value={form.gitignore}
          disabled={writing}
          onChange={(event) => set({ gitignore: event.target.value })}
        />
        <Tooltip content={t('git.init.writeGitignore')}>
          <IconButton
            className={styles.write}
            aria-label={t('git.init.writeGitignore')}
            aria-busy={writing}
            disabled={writing}
            onClick={() => commands.execute('git.writeGitignore')}
          >
            <Sparkles size={13} aria-hidden className={writing ? styles.spin : undefined} />
          </IconButton>
        </Tooltip>
      </div>
      <div className={styles.switchRow}>
        <Switch
          checked={form.firstCommit}
          label={t('git.init.firstCommit')}
          onChange={(firstCommit) => set({ firstCommit })}
        />
        <span aria-hidden>{t('git.init.firstCommit')}</span>
      </div>
      <Button
        type="submit"
        variant="primary"
        size="sm"
        className={styles.submit}
        disabled={form.branch.trim() === '' || writing || running !== null}
        aria-busy={running === 'init'}
      >
        {t('git.init.submit')}
      </Button>
    </form>
  );
}

export function GitWindow() {
  const { t } = useTranslation();
  const state = useGit((store) => store.state);
  const error = useGit((store) => store.error);

  return (
    <div className={styles.window}>
      <div className={styles.header}>
        <SectionLabel>{t('toolWindow.git')}</SectionLabel>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          <span className={styles.errorText}>{error}</span>
          <button
            type="button"
            className={styles.dismiss}
            onClick={() => useGit.getState().clearError()}
          >
            {t('common.close')}
          </button>
        </p>
      )}
      <div className={styles.scroll}>
        {state?.kind === 'missing' && <p className={styles.note}>{t('git.missing')}</p>}
        {state?.kind === 'none' && <InitForm />}
        {state?.kind === 'repository' && <RepositoryView repository={state.repository} />}
      </div>
    </div>
  );
}
