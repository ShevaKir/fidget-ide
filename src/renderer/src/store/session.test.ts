import type { AgentEvent } from '../../../shared/agent/events';
import { emptyTranscript } from '../../../shared/agent/transcript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectWaitingCount, useSessions } from './session';

const request = {
  type: 'permission_request',
  request: { requestId: 'r', tool: 'Bash', input: {}, canAlwaysAllow: false },
} as const;

beforeEach(() => {
  useSessions.setState({
    sessions: {},
    history: [],
    external: {},
    knownCommands: [],
    promptHistory: [],
    defaultMode: 'manual',
  });
  vi.stubGlobal('window', {
    fidget: {
      sendToAgent: vi.fn(async () => undefined),
      setAgentMode: vi.fn(),
      getAgentMode: vi.fn(async () => 'acceptEdits'),
      renameSession: vi.fn(),
      closeSession: vi.fn(),
      listSessions: vi.fn(async () => []),
    },
  });
});

function newSessionFor(id: string) {
  return {
    ...emptyTranscript,
    id,
    title: null,
    model: null,
    draft: '',
    draftImages: [],
    queue: [],
    sentNow: [],
    resume: false,
    dismissedProblems: [],
  };
}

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
          ...emptyTranscript,
          id,
          title: 'old',
          model: null,
          draft: '',
          draftImages: [],
          queue: [],
          sentNow: [],
          resume: true,
          dismissedProblems: [],
        },
      },
    }));
    send(id, 'continue');
    send(id, 'and more');

    const calls = vi.mocked(window.fidget.sendToAgent).mock.calls;
    expect(calls.map((call) => call[3].resume)).toEqual([true, false]);
  });

  it('queues prompts during a turn and sends them in order', () => {
    const { create, setDraft, submit, receive } = useSessions.getState();
    const id = create();
    const prompt = (text: string) => {
      setDraft(id, text);
      submit(id);
    };
    prompt('first');
    prompt('second');
    prompt('third');
    expect(useSessions.getState().sessions[id]?.queue).toEqual(['second', 'third']);

    receive({ sessionId: id, event: { type: 'turn_finished', outcome: 'success' } });
    expect(useSessions.getState().sessions[id]?.queue).toEqual(['third']);
    const sent = vi.mocked(window.fidget.sendToAgent).mock.calls.map((call) => call[1]);
    expect(sent).toEqual(['first', 'second']);
  });

  describe('send now', () => {
    function queued(...texts: string[]) {
      const { create, setDraft, submit } = useSessions.getState();
      const id = create();
      for (const text of texts) {
        setDraft(id, text);
        submit(id);
      }
      return id;
    }
    const sendNowCalls = () => vi.mocked(window.fidget.sendNowToAgent).mock.calls;
    const session = (id: string) => useSessions.getState().sessions[id];

    beforeEach(() => {
      vi.mocked(window.fidget).sendNowToAgent = vi.fn(async () => undefined);
    });

    it('hands a queued prompt to the running turn and shows it when the agent gets it', () => {
      const id = queued('first', 'second', 'third');
      useSessions.getState().sendQueuedNow(id, 1);

      expect(session(id)?.queue).toEqual(['second']);
      const [call] = sendNowCalls();
      expect(call?.[0]).toBe(id);
      expect(call?.[2]).toBe('third');
      const messageId = call?.[1] ?? '';
      expect(session(id)?.sentNow).toEqual([{ id: messageId, text: 'third' }]);

      useSessions
        .getState()
        .receive({ sessionId: id, event: { type: 'user_message', id: messageId, text: 'third' } });
      expect(session(id)?.sentNow).toEqual([]);
      expect(session(id)?.items.at(-1)).toMatchObject({ kind: 'user', id: messageId });
    });

    it('lets a message the turn did not read start the next turn before the queue', () => {
      const id = queued('first', 'second', 'third');
      const { sendQueuedNow, receive } = useSessions.getState();
      sendQueuedNow(id, 1);
      const messageId = sendNowCalls()[0]?.[1] ?? '';

      receive({ sessionId: id, event: { type: 'turn_finished', outcome: 'success' } });
      expect(window.fidget.sendToAgent).toHaveBeenCalledTimes(1);

      receive({ sessionId: id, event: { type: 'user_message', id: messageId, text: 'third' } });
      expect(session(id)?.turnActive).toBe(true);
      receive({ sessionId: id, event: { type: 'turn_finished', outcome: 'success' } });
      const sent = vi.mocked(window.fidget.sendToAgent).mock.calls.map((call) => call[1]);
      expect(sent).toEqual(['first', 'second']);
    });

    it('puts undelivered messages back in the queue when the process dies', () => {
      const id = queued('first', 'second', 'third');
      useSessions.getState().sendQueuedNow(id, 1);
      useSessions.getState().receive({ sessionId: id, event: { type: 'error', message: 'gone' } });
      expect(session(id)?.queue).toEqual(['third', 'second']);
      expect(session(id)?.sentNow).toEqual([]);
    });

    it('sends at once when no turn is running', () => {
      const id = queued('first', 'second');
      const { receive, sendQueuedNow } = useSessions.getState();
      receive({ sessionId: id, event: { type: 'turn_finished', outcome: 'error', message: 'x' } });
      sendQueuedNow(id, 0);
      expect(sendNowCalls()).toHaveLength(0);
      const sent = vi.mocked(window.fidget.sendToAgent).mock.calls.map((call) => call[1]);
      expect(sent).toEqual(['first', 'second']);
    });
  });

  it('holds the queue after a failed turn', () => {
    const { create, setDraft, submit, receive } = useSessions.getState();
    const id = create();
    setDraft(id, 'first');
    submit(id);
    setDraft(id, 'second');
    submit(id);
    receive({
      sessionId: id,
      event: { type: 'turn_finished', outcome: 'error', message: 'boom' },
    });
    expect(useSessions.getState().sessions[id]?.queue).toEqual(['second']);
    expect(window.fidget.sendToAgent).toHaveBeenCalledTimes(1);
  });

  it('remembers prompts newest first, without repeats', () => {
    const { create, setDraft, submit, receive } = useSessions.getState();
    const id = create();
    for (const text of ['one', 'two', 'one']) {
      setDraft(id, text);
      submit(id);
      receive({ sessionId: id, event: { type: 'turn_finished', outcome: 'success' } });
    }
    expect(useSessions.getState().promptHistory).toEqual(['one', 'two']);
  });

  it('keeps commands learned in any session', () => {
    const { create, receive } = useSessions.getState();
    const id = create();
    receive({ sessionId: id, event: { type: 'commands_changed', commands: ['review'] } });
    expect(useSessions.getState().knownCommands).toEqual(['review']);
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

  it('clears into a fresh session with the same mode and closes the old one', () => {
    const { create, send, clear } = useSessions.getState();
    const id = create();
    send(id, 'hello');
    useSessions.setState((state) => ({
      sessions: {
        ...state.sessions,
        [id]: { ...(state.sessions[id] ?? newSessionFor(id)), mode: 'plan', turnActive: false },
      },
    }));
    const next = clear(id);
    expect(next).not.toBe(id);
    const sessions = useSessions.getState().sessions;
    expect(sessions[id]).toBeUndefined();
    expect(sessions[next ?? '']).toMatchObject({ mode: 'plan', items: [] });
    expect(window.fidget.closeSession).toHaveBeenCalledWith(id);
  });

  it('does not clear while the agent works', () => {
    const { create, send, clear } = useSessions.getState();
    const id = create();
    send(id, 'hello');
    expect(clear(id)).toBeNull();
  });
});

describe('permission mode', () => {
  it('starts new sessions with the project mode', async () => {
    const { create, loadDefaultMode } = useSessions.getState();
    const early = create();
    await loadDefaultMode();
    const later = create();
    const { sessions } = useSessions.getState();
    expect(sessions[early]?.mode).toBe('acceptEdits');
    expect(sessions[later]?.mode).toBe('acceptEdits');
  });

  it('applies a choice to every open session and to the next ones', () => {
    const { create, setMode } = useSessions.getState();
    const first = create();
    const second = create();
    useSessions.setState({ external: { [second]: { sessionId: second, busy: false } as never } });
    const third = create();
    setMode(first, 'auto');
    const { sessions } = useSessions.getState();
    expect(sessions[first]?.mode).toBe('auto');
    expect(sessions[third]?.mode).toBe('auto');
    expect(sessions[second]?.mode).toBe('manual');
    expect(window.fidget.setAgentMode).toHaveBeenCalledWith(first, 'auto');
    expect(window.fidget.setAgentMode).toHaveBeenCalledWith(third, 'auto');
    expect(window.fidget.setAgentMode).not.toHaveBeenCalledWith(second, 'auto');
    const next = create();
    expect(useSessions.getState().sessions[next]?.mode).toBe('auto');
  });
});

describe('closed problems', () => {
  const failed: AgentEvent = {
    type: 'mcp_changed',
    servers: [{ name: 'broken', status: 'failed' }],
  };
  const dismissed = () => useSessions.getState().sessions['a']?.dismissedProblems;
  const receive = (event: AgentEvent) => useSessions.getState().receive({ sessionId: 'a', event });

  it('stay closed until the server recovers and fails again', () => {
    useSessions.setState({ sessions: { a: newSessionFor('a') } });
    receive(failed);
    useSessions.getState().dismissProblems('a', ['mcp:broken']);
    receive(failed);
    expect(dismissed()).toEqual(['mcp:broken']);
    receive({ type: 'mcp_changed', servers: [{ name: 'broken', status: 'connected' }] });
    expect(dismissed()).toEqual([]);
  });
});
