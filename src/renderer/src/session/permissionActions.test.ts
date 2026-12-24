import { describe, expect, it } from 'vitest';
import type { PermissionItem } from '../../../shared/agent/transcript';
import { pendingRequest, requestPrimaryResponses } from './permissionActions';

const item = (state: PermissionItem['state'], id: string): PermissionItem => ({
  kind: 'permission',
  id,
  requestId: id,
  tool: 'Bash',
  input: {},
  canAlwaysAllow: false,
  state,
});

describe('pendingRequest', () => {
  it('finds the oldest open request', () => {
    expect(
      pendingRequest([item('allowed', 'a'), item('pending', 'b'), item('pending', 'c')])?.id,
    ).toBe('b');
  });

  it('returns nothing when no request is open', () => {
    expect(pendingRequest([item('denied', 'a')])).toBeUndefined();
  });
});

describe('requestPrimaryResponses', () => {
  it('offers lasting approval only when a rule exists', () => {
    expect(requestPrimaryResponses(item('pending', 'a')).always).toBeUndefined();
    const withRule = { ...item('pending', 'a'), canAlwaysAllow: true };
    expect(requestPrimaryResponses(withRule).always).toEqual({ kind: 'allowAlways' });
  });

  it('leaves a dangerous request to its own button', () => {
    const responses = requestPrimaryResponses({ ...item('pending', 'a'), dangerous: true });
    expect(responses.allow).toBeUndefined();
    expect(responses.always).toBeUndefined();
  });
});
