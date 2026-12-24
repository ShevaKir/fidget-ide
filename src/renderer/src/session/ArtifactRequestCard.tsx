import { useTranslation } from 'react-i18next';
import type { ArtifactRequest, RequestResponse } from '../../../shared/agent/events';
import type { PermissionItem } from '../../../shared/agent/transcript';
import { Button } from '../ui';
import { DEFAULT_DENY_MESSAGE, permissionKeys, RESOLVED_LABEL } from './permissionActions';
import styles from './RequestCard.module.css';

interface ArtifactRequestCardProps {
  item: PermissionItem;
  request: ArtifactRequest;
  respond(id: string, response: RequestResponse): void;
}

/** What goes to claude.ai and who sees it, instead of a tool name and its input (D-169). */
export function ArtifactRequestCard({ item, request, respond }: ArtifactRequestCardProps) {
  const { t } = useTranslation();
  const { action, title, file, detail } = request;
  const name = title ?? file?.split(/[\\/]/).at(-1) ?? '';

  if (item.state !== 'pending') {
    return (
      <div className={styles.resolved}>
        {t(`session.artifact.resolved.${action}`)} {name} · {t(RESOLVED_LABEL[item.state])}
      </div>
    );
  }

  const deny = (
    <Button
      variant="ghost"
      onClick={() => respond(item.id, { kind: 'deny', message: DEFAULT_DENY_MESSAGE })}
    >
      {t('session.permission.deny')}
      <kbd>N</kbd>
    </Button>
  );

  return (
    <section className={styles.card} aria-label={t(`session.artifact.ask.${action}`)}>
      <h3>{t(`session.artifact.ask.${action}`)}</h3>
      {title && <p>{title}</p>}
      {file && <code className={styles.target}>{file}</code>}
      <p>{t(`session.artifact.note.${action}`)}</p>
      {detail && action !== 'delete' && <small className={styles.detail}>{detail}</small>}
      <div className={styles.actions}>
        {item.dangerous && deny}
        <Button
          variant={item.dangerous ? 'danger' : 'success'}
          onClick={() => respond(item.id, { kind: 'allow' })}
        >
          {t(`session.artifact.allow.${action}`)}
          {!item.dangerous && <kbd>Y</kbd>}
        </Button>
        {item.canAlwaysAllow && (
          <Button onClick={() => respond(item.id, { kind: 'allowAlways' })}>
            {t('session.permission.always')}
            <kbd>A</kbd>
          </Button>
        )}
        {!item.dangerous && deny}
      </div>
      <small className={styles.hint}>
        {t('session.permission.keyHint', { keys: permissionKeys(item) })}
      </small>
    </section>
  );
}
