import type { RequestResponse } from '../../../shared/agent/events';
import type { PermissionItem, TranscriptItem } from '../../../shared/agent/transcript';

export function pendingRequest(items: TranscriptItem[]): PermissionItem | undefined {
  return items.find(
    (item): item is PermissionItem => item.kind === 'permission' && item.state === 'pending',
  );
}

interface PrimaryResponses {
  /** Missing for what cannot be undone: that takes a click. */
  allow?: RequestResponse;
  always?: RequestResponse;
  deny: RequestResponse;
}

export const DEFAULT_DENY_MESSAGE = 'The user denied this action.';

export function requestPrimaryResponses(request: PermissionItem): PrimaryResponses {
  return {
    ...(request.dangerous ? {} : { allow: { kind: 'allow' } }),
    ...(request.canAlwaysAllow ? { always: { kind: 'allowAlways' } } : {}),
    deny: { kind: 'deny', message: DEFAULT_DENY_MESSAGE },
  };
}

/** The keys that answer a request, for the hint under it. */
export function permissionKeys(request: PermissionItem): string {
  const { allow, always } = requestPrimaryResponses(request);
  return [allow && 'Y', always && 'A', 'N'].filter(Boolean).join(', ');
}

export const RESOLVED_LABEL = {
  allowed: 'session.permission.allowed',
  denied: 'session.permission.denied',
  answered: 'session.permission.allowed',
  cancelled: 'session.permission.cancelled',
} as const;
