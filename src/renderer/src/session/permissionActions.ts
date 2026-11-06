import type { RequestResponse } from '../../../shared/agent/events';
import type { PermissionItem, TranscriptItem } from '../../../shared/agent/transcript';

export function pendingRequest(items: TranscriptItem[]): PermissionItem | undefined {
  return items.find(
    (item): item is PermissionItem => item.kind === 'permission' && item.state === 'pending',
  );
}

interface PrimaryResponses {
  allow: RequestResponse;
  always?: RequestResponse;
  deny: RequestResponse;
}

export const DEFAULT_DENY_MESSAGE = 'The user denied this action.';

export function requestPrimaryResponses(request: PermissionItem): PrimaryResponses {
  return {
    allow: { kind: 'allow' },
    ...(request.canAlwaysAllow ? { always: { kind: 'allowAlways' } } : {}),
    deny: { kind: 'deny', message: DEFAULT_DENY_MESSAGE },
  };
}
