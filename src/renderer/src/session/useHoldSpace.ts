import { useEffect, useRef, type KeyboardEvent } from 'react';
import { commands } from '../commands';
import { useDictation } from '../store/dictation';
import { useSessions } from '../store/session';

/** Longer than a press while typing, short enough not to feel like waiting. */
const HOLD_MS = 400;

/**
 * Dictation while Space is held in the prompt (D-176). The press types its space as usual;
 * holding takes the space back and starts the microphone, letting go stops it.
 */
export function useHoldSpace(sessionId: string, onStart: () => void) {
  const timer = useRef<number | null>(null);
  const holding = useRef(false);

  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const release = () => {
    cancel();
    if (!holding.current) return;
    holding.current = false;
    useDictation.getState().stop(sessionId);
  };
  useEffect(() => cancel, []);

  return {
    /** True when the key is taken and must do nothing else. */
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
      const modified = event.shiftKey || event.ctrlKey || event.altKey || event.metaKey;
      if (event.code !== 'Space' || modified || event.nativeEvent.isComposing) {
        // Fast typing presses the next key before Space is up.
        cancel();
        return false;
      }
      if (event.repeat) {
        const taken = timer.current !== null || holding.current;
        if (taken) event.preventDefault();
        return taken;
      }
      cancel();
      if (useDictation.getState().phase !== 'idle') return false;
      const { value, selectionStart } = event.currentTarget;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        if (useDictation.getState().phase !== 'idle') return;
        holding.current = true;
        useSessions.getState().setDraft(sessionId, value);
        onStart();
        commands.execute('prompt.dictate', { id: sessionId, at: selectionStart });
      }, HOLD_MS);
      return false;
    },
    onKeyUp: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.code === 'Space') release();
    },
    /** The key may be let go in another window, where nobody tells about it. */
    onBlur: release,
  };
}
