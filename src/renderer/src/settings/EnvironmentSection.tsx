import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  GitIdentity,
  ToolActionKind,
  ToolCommand,
  ToolGroup,
  ToolStatus,
} from '../../../shared/environment';
import { useAppSettings } from '../store/appSettings';
import { useEnvironment } from '../store/environment';
import { useTerminals } from '../store/terminals';
import { Button, Dialog, IconButton, Input, Loading, SectionLabel } from '../ui';
import { ClaudeDetails } from './ClaudeDetails';
import styles from './SettingsView.module.css';

const groups: ToolGroup[] = ['required', 'recommended', 'optional', 'system'];
const CHROME_DOWNLOAD = 'https://www.google.com/chrome/';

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
  const focus = useAppSettings((state) => state.focusSection);
  const [open, setOpen] = useState(tool.id === 'claude' && focus === 'claude');
  const name = tool.label ?? t(`settings.env.tool.${tool.id}`);
  const expandable = tool.id === 'claude' && tool.found;
  const needsIdentity =
    tool.id === 'git' && identity !== null && (!identity.name || !identity.email);

  let status: string;
  if (!tool.found) status = t('settings.env.missing');
  else status = tool.version ?? t('settings.env.found');

  return (
    <li className={styles.tool} aria-label={name}>
      <div className={styles.toolRow}>
        <span className={styles.toolName}>
          {expandable ? (
            <IconButton
              aria-label={t('settings.env.details', { tool: name })}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? (
                <ChevronDown size={13} aria-hidden />
              ) : (
                <ChevronRight size={13} aria-hidden />
              )}
            </IconButton>
          ) : (
            <span className={styles.chevronSpace} />
          )}
          {name}
        </span>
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
          {!tool.found && tool.install && (
            <Button
              size="sm"
              onClick={() =>
                onAction({ tool, kind: 'install', command: tool.install as ToolCommand })
              }
            >
              {t('settings.env.install')}
            </Button>
          )}
          {!tool.found && tool.id === 'chrome' && (
            <Button size="sm" onClick={() => window.fidget.openExternal(CHROME_DOWNLOAD)}>
              {t('settings.env.download')}
            </Button>
          )}
          {tool.found && tool.signedIn === false && tool.signIn && (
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
      {expandable && open && (
        <div className={styles.toolNote}>
          <ClaudeDetails />
        </div>
      )}
    </li>
  );
}

/**
 * The tools Fidget IDE works on top of (0.4.1, spec 4.23, D-147): one row each, with its
 * version, sign-in and what installs it. Nothing runs before the user saw the command.
 */
export function EnvironmentSection() {
  const { t } = useTranslation();
  const environment = useEnvironment((state) => state.state);
  const checking = useEnvironment((state) => state.checking);
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    void useEnvironment.getState().refresh();
  }, []);

  if (!environment) return <Loading />;

  function run() {
    if (!pending) return;
    setPending(null);
    void useTerminals.getState().openToolAction(pending.tool.id, pending.kind);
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
