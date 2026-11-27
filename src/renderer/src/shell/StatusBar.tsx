import { CircleArrowUp, CircleCheck, GitBranch } from 'lucide-react';
import type { ClaudeUpdate } from '../../../shared/claude-update';
import type { ClaudeInstall } from '../../../shared/ipc';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { limitWarning } from '../../../shared/agent/limits';
import { commands } from '../commands';
import { useGit } from '../store/git';
import { useAgentState, useMinuteClock } from '../store/agent';
import { connectClaude, useClaude } from '../store/claude';
import { LanguageBar } from './LanguageBar';
import styles from './StatusBar.module.css';

/** Says nothing about limits until one gets close to running out (D-086). */
function LimitWarning() {
  const { t } = useTranslation();
  const now = useMinuteClock();
  const warning = useAgentState((state) => limitWarning(state.limits, now));
  if (!warning) return null;
  return (
    <button
      type="button"
      className={styles.warning}
      title={t('statusBar.limitWarningHint')}
      onClick={() => commands.execute('toolWindow.show', { id: 'inspector' })}
    >
      {t(`statusBar.limitWarning.${warning.id}`, { percent: warning.percent })}
    </button>
  );
}

/**
 * The installed version, with a mark once the check has answered: an update exists, or this
 * is the newest one. In a project window a click opens the Claude Code settings (D-138).
 */
function ClaudeVersion({
  install,
  update,
}: {
  install: ClaudeInstall;
  update: ClaudeUpdate | null | undefined;
}) {
  const { t } = useTranslation();
  const text = install.version
    ? t('statusBar.claudeFound', { version: install.version })
    : t('statusBar.claudeUnknownVersion');
  const known = update?.latest ? update : null;
  const mark = known?.available ? (
    <CircleArrowUp size={12} className={styles.updateMark} aria-hidden />
  ) : known ? (
    <CircleCheck size={12} className={styles.currentMark} aria-hidden />
  ) : null;
  const hint = known?.available
    ? t('statusBar.claudeUpdate', { version: known.latest })
    : known
      ? t('statusBar.claudeCurrent')
      : install.path;
  if (update === undefined && !known) {
    return <span title={install.path}>{text}</span>;
  }
  return (
    <button
      type="button"
      className={styles.claude}
      title={hint}
      aria-label={`${text}. ${hint}`}
      onClick={() => commands.execute('settings.open', { section: 'claude' })}
    >
      {text}
      {mark}
    </button>
  );
}

/** The branch, or "No git" outside a repository; a click opens the Git window (D-120). */
function BranchStatus() {
  const { t } = useTranslation();
  const state = useGit((store) => store.state);
  if (!state) return null;
  const repository = state.kind === 'repository' ? state.repository : null;
  return (
    <button
      type="button"
      className={styles.branch}
      title={t('statusBar.openGit')}
      onClick={() => commands.execute('toolWindow.show', { id: 'git' })}
    >
      <GitBranch size={12} aria-hidden />
      {repository ? (repository.branch ?? t('git.detached')) : t('statusBar.noGit')}
      {repository && repository.ahead > 0 && <span>↑{repository.ahead}</span>}
      {repository && repository.behind > 0 && <span>↓{repository.behind}</span>}
    </button>
  );
}

interface StatusBarProps {
  /** Project windows only: the launcher has no Agent overview to open. */
  inProject?: boolean;
}

export function StatusBar({ inProject = false }: StatusBarProps) {
  const { t } = useTranslation();
  const claude = useClaude((state) => state.install);
  const update = useClaude((state) => state.update);

  useEffect(() => connectClaude(inProject), [inProject]);

  return (
    <footer className={styles.bar}>
      {inProject && <BranchStatus />}
      {inProject && <LanguageBar />}
      <span className={styles.spacer} />
      {import.meta.env.DEV && inProject && (
        <button
          type="button"
          className={styles.link}
          onClick={() => commands.execute('tab.openKit')}
        >
          {t('statusBar.uiKit')}
        </button>
      )}
      {inProject && <LimitWarning />}
      {claude === null && <span>{t('statusBar.claudeMissing')}</span>}
      {claude && <ClaudeVersion install={claude} update={inProject ? update : undefined} />}
    </footer>
  );
}
