import { memo, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { RequestResponse } from '../../../shared/agent/events';
import type { PermissionItem } from '../../../shared/agent/transcript';
import { useSessions } from '../store/session';
import { Button, Input } from '../ui';
import { ArtifactRequestCard } from './ArtifactRequestCard';
import { Markdown } from './Markdown';
import { DEFAULT_DENY_MESSAGE, permissionKeys, RESOLVED_LABEL } from './permissionActions';
import { requestPreview, usefulDescription, type RequestPreview } from './requestPreview';
import styles from './RequestCard.module.css';
import { summarizeTool } from './toolSummary';

function planText(input: unknown): string | null {
  const plan = (input as { plan?: unknown } | null)?.plan;
  return typeof plan === 'string' ? plan : null;
}

function Preview({ preview }: { preview: NonNullable<RequestPreview> }) {
  if (preview.kind === 'text') return <pre className={styles.preview}>{preview.text}</pre>;
  return (
    <pre className={styles.preview}>
      <span className={styles.removed}>{preview.removed}</span>
      {'\n'}
      <span className={styles.added}>{preview.added}</span>
    </pre>
  );
}

interface PermissionCardProps {
  item: PermissionItem;
  sessionId: string;
}

export const PermissionCard = memo(function PermissionCard({
  item,
  sessionId,
}: PermissionCardProps) {
  const { t } = useTranslation();
  const respondTo = useSessions((state) => state.respond);
  const respond = (id: string, response: RequestResponse) => respondTo(sessionId, id, response);
  const [commenting, setCommenting] = useState(false);
  const [comment, setComment] = useState('');
  const { target } = summarizeTool(item.tool, item.input);
  const plan = item.tool === 'ExitPlanMode' ? planText(item.input) : null;

  if (item.artifact) {
    return <ArtifactRequestCard item={item} request={item.artifact} respond={respond} />;
  }

  if (item.state !== 'pending') {
    return (
      <div className={styles.resolved}>
        {item.tool} {target} · {t(RESOLVED_LABEL[item.state])}
      </div>
    );
  }

  const description = usefulDescription(item.description, target);
  const preview = requestPreview(item.tool, item.input);
  const deny = (message: string) => respond(item.id, { kind: 'deny', message });

  function handleCommentKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') deny(comment.trim() || DEFAULT_DENY_MESSAGE);
  }

  return (
    <section
      className={styles.card}
      aria-label={t('session.permission.title', { tool: item.tool })}
    >
      <h3>
        {plan === null
          ? t('session.permission.title', { tool: item.tool })
          : t('session.permission.planTitle')}
      </h3>
      {description && plan === null && <p>{description}</p>}
      {target && <code className={styles.target}>{target}</code>}
      {preview && <Preview preview={preview} />}
      {plan !== null && <Markdown text={plan} streaming={false} />}

      {commenting ? (
        <>
          <Input
            autoFocus
            aria-label={t('session.permission.commentLabel')}
            placeholder={t('session.permission.commentPlaceholder')}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            onKeyDown={handleCommentKey}
          />
          <div className={styles.actions}>
            <Button variant="danger" onClick={() => deny(comment.trim() || DEFAULT_DENY_MESSAGE)}>
              {t('session.permission.sendDenial')}
            </Button>
            <Button variant="ghost" onClick={() => setCommenting(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className={styles.actions}>
            <Button
              variant={item.dangerous ? 'danger' : 'success'}
              onClick={() => respond(item.id, { kind: 'allow' })}
            >
              {plan === null ? t('session.permission.allow') : t('session.permission.planApprove')}
              {!item.dangerous && <kbd>Y</kbd>}
            </Button>
            {item.canAlwaysAllow && (
              <Button onClick={() => respond(item.id, { kind: 'allowAlways' })}>
                {t('session.permission.always')}
                <kbd>A</kbd>
              </Button>
            )}
            <Button variant="ghost" onClick={() => deny(DEFAULT_DENY_MESSAGE)}>
              {plan === null ? t('session.permission.deny') : t('session.permission.planReject')}
              <kbd>N</kbd>
            </Button>
            <Button variant="ghost" onClick={() => setCommenting(true)}>
              {t('session.permission.denyWithComment')}
            </Button>
          </div>
          <small className={styles.hint}>
            {t('session.permission.keyHint', {
              keys: permissionKeys(item),
            })}
          </small>
        </>
      )}
    </section>
  );
});
