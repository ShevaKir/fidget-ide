import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  runKey,
  type GitIdentity,
  type ToolActionKind,
  type ToolCommand,
  type ToolGroup,
  type ToolStatus,
} from '../../../shared/environment';
import { useAppSettings } from '../store/appSettings';
import { useEnvironment } from '../store/environment';
import { isActive, useToolRuns } from '../store/toolRuns';
import { Button, Dialog, Input, Loading, SectionLabel } from '../ui';
import { ClaudeDetails } from './ClaudeDetails';
import { ToolRunCard } from './ToolRunCard';
import styles from './SettingsView.module.css';

const groups: ToolGroup[] = ['required', 'recommended', 'optional', 'system'];

interface Pending {
  tool: ToolStatus;
  kind: ToolActionKind;
  command: ToolCommand;
}

function IdentityForm({ identity }: { identity: GitIdentity }) {
  const { t } = useTranslation();
  const [name, setName] = useState(identity.name);
  const [email, setEmail] = useState(identity.email);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Kept across the recheck after a save, so "Saved" stays until the next edit.
  const changed = name.trim() !== identity.name || email.trim() !== identity.email;

  async function save() {
    setError(null);
    try {
      await window.fidget.setGitIdentity({ name: name.trim(), email: email.trim() });
      setSaved(true);
      void useEnvironment.getState().refresh();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  }

  return (
    <form
      className={styles.identity}
      aria-label={t('settings.env.identity')}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className={styles.hint}>{t('settings.env.identityHint')}</p>
      <div className={styles.identityFields}>
        <Input
          aria-label={t('settings.env.name')}
          placeholder={t('settings.env.name')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
        />
        <Input
          aria-label={t('settings.env.email')}
          placeholder={t('settings.env.email')}
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setSaved(false);
          }}
        />
        <Button type="submit" disabled={!changed || !name.trim() || !email.trim()}>
          {t('common.save')}
        </Button>
      </div>
      {saved && !changed && <p className={styles.hint}>{t('settings.env.identitySaved')}</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The official page an install command comes from (D-150). */
function SourceLink({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <span className={styles.hint}>
      {t('settings.env.source')}{' '}
      <a
        href={url}
        className={styles.link}
        onClick={(event) => {
          event.preventDefault();
          void window.fidget.openExternal(url);
        }}
      >
        {url.replace(/^https:\/\//, '').replace(/\/$/, '')}
      </a>
    </span>
  );
}

function ToolRow({
  tool,
  onAction,
  identity,
}: {
  tool: ToolStatus;
  onAction: (pending: Pending) => void;
  identity: GitIdentity | null;
}) {
  const { t } = useTranslation();
  const name = tool.label ?? t(`settings.env.tool.${tool.id}`);
  const install = useToolRuns((state) => state.runs[runKey(tool.id, 'install')]);
  const signIn = useToolRuns((state) => state.runs[runKey(tool.id, 'signIn')]);
  const busy = isActive(install) || isActive(signIn);
  const rowRef = useRef<HTMLLIElement>(null);
  const focus = useAppSettings((state) => state.focusSection);
  const needsIdentity =
    tool.id === 'git' && identity !== null && (!identity.name || !identity.email);

  // The status bar and the notices lead here; the row is there even when Claude Code is missing
  // or signed out, unlike its details below.
  useEffect(() => {
    if (focus !== 'claude' || tool.id !== 'claude') return;
    rowRef.current?.scrollIntoView({ block: 'start' });
    useAppSettings.setState({ focusSection: null });
  }, [focus, tool.id]);

  let status: string;
  if (!tool.found) status = t('settings.env.missing');
  else status = tool.version ?? t('settings.env.found');

  return (
    <li ref={rowRef} className={styles.tool} aria-label={name}>
      <div className={styles.toolRow}>
        <span className={styles.toolName}>{name}</span>
        <span className={styles.toolFacts}>
          <span className={tool.found ? styles.value : styles.notice}>{status}</span>
          {tool.found && tool.signedIn === true && (
            <span className={styles.hint}>
              {tool.account
                ? t('settings.env.signedInAs', { account: tool.account })
                : t('settings.env.signedIn')}
            </span>
          )}
          {tool.found && tool.signedIn === false && (
            <span className={styles.notice}>{t('settings.env.signedOut')}</span>
          )}
        </span>
        <span className={styles.toolActions}>
          {!busy && !tool.found && tool.install && (
            <Button
              size="sm"
              onClick={() =>
                onAction({ tool, kind: 'install', command: tool.install as ToolCommand })
              }
            >
              {t('settings.env.install')}
            </Button>
          )}
          {!tool.found && tool.installHint === 'manual' && tool.source && (
            <Button size="sm" onClick={() => window.fidget.openExternal(tool.source as string)}>
              {t('settings.env.download')}
            </Button>
          )}
          {!busy && tool.found && tool.signedIn === false && tool.signIn && (
            <Button
              size="sm"
              onClick={() =>
                onAction({ tool, kind: 'signIn', command: tool.signIn as ToolCommand })
              }
            >
              {t('settings.env.signIn')}
            </Button>
          )}
        </span>
      </div>
      {!tool.found && tool.source && tool.installHint !== 'manual' && (
        <p className={styles.toolNote}>
          <SourceLink url={tool.source} />
        </p>
      )}
      {install && <ToolRunCard run={install} name={name} />}
      {signIn && <ToolRunCard run={signIn} name={name} />}
      {!tool.found && tool.installHint === 'needsPackageManager' && (
        <p className={styles.toolNote}>{t('settings.env.needsPackageManager')}</p>
      )}
      {tool.others.length > 0 && (
        <div className={styles.toolNote}>
          <p className={styles.notice}>
            {t('settings.env.otherInstalls', { count: tool.others.length })}
          </p>
          <p className={styles.hint}>{t('settings.env.inUse', { path: tool.path })}</p>
          {tool.others.map((other) => (
            <code key={other} className={styles.command}>
              {other}
            </code>
          ))}
        </div>
      )}
      {tool.id === 'git' && identity !== null && (
        <div className={styles.toolNote}>
          {needsIdentity && <p className={styles.notice}>{t('settings.env.identityMissing')}</p>}
          <IdentityForm identity={identity} />
        </div>
      )}
      {tool.id === 'claude' && tool.found && (
        <div className={styles.toolNote}>
          <ClaudeDetails />
        </div>
      )}
    </li>
  );
}

/**
 * The tools Fidget IDE works on top of (0.4.1, spec 4.23, D-147): one row each, with its
 * version, sign-in and what installs it. Nothing runs before the user saw the command; then a
 * card under the row shows how it goes (D-149). Launcher's first-run setup shows the same rows,
 * Claude Code's update included (D-156).
 */
export function EnvironmentSection() {
  const { t } = useTranslation();
  const environment = useEnvironment((state) => state.state);
  const checking = useEnvironment((state) => state.checking);
  const runError = useToolRuns((state) => state.error);
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    void useEnvironment.getState().refresh();
  }, []);

  if (!environment) return <Loading />;

  function run() {
    if (!pending) return;
    setPending(null);
    void useToolRuns.getState().start(pending.tool.id, pending.kind);
  }

  const pendingName = pending
    ? (pending.tool.label ?? t(`settings.env.tool.${pending.tool.id}`))
    : '';

  return (
    <>
      {groups.map((group) => {
        const tools = environment.tools.filter((tool) => tool.group === group);
        return (
          <div key={group} className={styles.group}>
            <SectionLabel>{t(`settings.env.group.${group}`)}</SectionLabel>
            <ul className={styles.rows}>
              {tools.map((tool) => (
                <ToolRow
                  key={tool.id}
                  tool={tool}
                  identity={tool.id === 'git' ? environment.gitIdentity : null}
                  onAction={setPending}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {runError && (
        <p className={styles.error} role="alert">
          {runError}
        </p>
      )}

      {environment.proxy.length > 0 && (
        <div className={styles.group}>
          <SectionLabel>{t('settings.env.proxy')}</SectionLabel>
          <p className={styles.hint}>{t('settings.env.proxyHint')}</p>
          {environment.proxy.map((variable) => (
            <code key={variable.name} className={styles.command}>
              {variable.name}={variable.value}
            </code>
          ))}
        </div>
      )}
      {environment.platform === 'win32' && <p className={styles.note}>{t('settings.env.wsl')}</p>}

      <div className={styles.actions}>
        <Button disabled={checking} onClick={() => void useEnvironment.getState().refresh()}>
          {t('settings.claude.recheck')}
        </Button>
      </div>

      <Dialog
        open={pending !== null}
        title={
          pending?.kind === 'signIn'
            ? t('settings.env.confirmSignIn', { tool: pendingName })
            : t('settings.env.confirmInstall', { tool: pendingName })
        }
        description={t('settings.env.confirmBody')}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <code className={styles.command}>{pending?.command.command}</code>
        {pending?.command.admin && <p className={styles.note}>{t('settings.env.admin')}</p>}
        {pending?.kind === 'install' && pending.tool.source && (
          <p className={styles.note}>
            <SourceLink url={pending.tool.source} />
          </p>
        )}
        <div className={styles.actions}>
          <Button variant="primary" onClick={run}>
            {pending?.kind === 'signIn' ? t('settings.env.signIn') : t('settings.env.install')}
          </Button>
          <Button variant="ghost" onClick={() => setPending(null)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
