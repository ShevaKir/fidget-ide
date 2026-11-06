import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectWaitingCount, useSessions } from './session';

const request = {
  type: 'permission_request',
  request: { requestId: 'r', tool: 'Bash', input: {}, canAlwaysAllow: false },
} as const;

beforeEach(() => {
  useSessions.setState({ sessions: {}, history: [] });
  vi.stubGlobal('window', {
    fidget: { sendToAgent: vi.fn(async () => undefined), renameSession: vi.fn() },
  });
});

describe('sessions', () => {
  it('keeps events inside their session', () => {
    const { create, receive } = useSessions.getState();
    const first = create();
    const second = create();
    receive({ sessionId: first, event: request });

    const { sessions } = useSessions.getState();
    expect(sessions[first]?.items).toHaveLength(1);
    expect(sessions[second]?.items).toHaveLength(0);
  });

  it('counts waiting sessions and moves between them', () => {
    const { create, receive, nextWaiting } = useSessions.getState();
    const first = create();
    create();
    const third = create();
    receive({ sessionId: first, event: request });
    receive({ sessionId: third, event: request });

    expect(selectWaitingCount(useSessions.getState())).toBe(2);
    expect(nextWaiting(first)).toBe(third);
    expect(nextWaiting(third)).toBe(first);
    expect(nextWaiting('other')).toBe(first);
  });

  it('titles a session from its first message', () => {
    const { create, send } = useSessions.getState();
    const id = create();
    send(id, 'Fix the login');
    send(id, 'Another');
    expect(useSessions.getState().sessions[id]?.title).toBe('Fix the login');
  });

  it('resumes only with the first message after opening history', () => {
    const { send } = useSessions.getState();
    const id = 'history-1';
    useSessions.setState((state) => ({
      sessions: {
        ...state.sessions,
        [id]: {
          id,
          items: [],
          status: 'idle',
          turnActive: false,
          backgroundTasks: 0,
          mode: 'manual',
          activeModel: null,
          title: 'old',
          model: null,
          draft: '',
          resume: true,
        },
      },
    }));
    send(id, 'continue');
    send(id, 'and more');

    const calls = vi.mocked(window.fidget.sendToAgent).mock.calls;
    expect(calls.map((call) => call[2].resume)).toEqual([true, false]);
  });

  it('drops an unused session but keeps a used one', () => {
    const { create, send, discardIfEmpty } = useSessions.getState();
    const empty = create();
    const used = create();
    send(used, 'hi');
    discardIfEmpty(empty);
    discardIfEmpty(used);
    expect(Object.keys(useSessions.getState().sessions)).toEqual([used]);
  });
});
