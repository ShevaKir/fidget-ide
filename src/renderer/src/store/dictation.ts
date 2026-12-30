import { create } from 'zustand';
import {
  DICTATION_SAMPLE_RATE,
  MAX_DICTATION_SECONDS,
  type DictationLanguage,
} from '../../../shared/dictation';
import { openMicrophone } from '../dictation/microphone';
import { replaceDictated, type DictatedSpan } from '../session/completion';
import { useAppSettings } from './appSettings';
import { useSessions } from './session';

export type DictationNotice = 'microphoneDenied' | 'dictationEmpty' | 'dictationFailed';

/** People press Stop on the last syllable; the sound still on its way is worth the wait. */
const TAIL_MS = 250;

interface DictationState {
  /** One microphone per window, so one dictation. */
  phase: 'idle' | 'starting' | 'recording' | 'recognizing';
  /** Whose prompt the text goes to. */
  sessionId: string | null;
  /** Where the prompt box puts its caret after new words; waits until the box is shown. */
  caret: { sessionId: string; at: number; final: boolean } | null;
  notice: { sessionId: string; kind: DictationNotice } | null;
  /** The words go to `at` in the draft, or to its end. */
  toggle(sessionId: string, at?: number): void;
  /** Ends the recording of this session, if there is one, and recognizes it. */
  stop(sessionId: string): void;
  clearNotice(): void;
}

let closeMicrophone: (() => void) | null = null;
let stopLive: (() => void) | null = null;
let span: DictatedSpan = { at: 0, inserted: '' };

export const useDictation = create<DictationState>((set, get) => {
  const end = (notice: DictationNotice | null) => {
    closeMicrophone?.();
    closeMicrophone = null;
    stopLive?.();
    stopLive = null;
    const { sessionId } = get();
    set({
      phase: 'idle',
      sessionId: null,
      notice: notice && sessionId ? { sessionId, kind: notice } : null,
    });
  };

  const write = (sessionId: string, value: string, final: boolean) => {
    const sessions = useSessions.getState();
    const next = replaceDictated(sessions.sessions[sessionId]?.draft ?? '', span, value);
    span = next.span;
    sessions.setDraft(sessionId, next.text);
    set({ caret: { sessionId, at: next.caret, final } });
  };

  const start = async (sessionId: string, language: DictationLanguage, at: number) => {
    span = { at, inserted: '' };
    set({ phase: 'starting', sessionId, notice: null });
    try {
      if ((await window.fidget.startDictation(language)) === 'denied') {
        end('microphoneDenied');
        return;
      }
      stopLive = window.fidget.onDictationText((text) => {
        const state = get();
        const current = state.phase === 'recording' || state.phase === 'recognizing';
        if (current && state.sessionId === sessionId) write(sessionId, text, false);
      });
      let samples = 0;
      closeMicrophone = await openMicrophone((piece) => {
        window.fidget.sendDictationAudio(piece);
        samples += piece.length;
        if (samples >= MAX_DICTATION_SECONDS * DICTATION_SAMPLE_RATE) get().stop(sessionId);
      });
      // Stopped before the microphone opened: there is nothing to recognize.
      if (get().phase !== 'starting') {
        window.fidget.cancelDictation();
        end(null);
        return;
      }
      set({ phase: 'recording' });
    } catch (error) {
      window.fidget.cancelDictation();
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      end(denied ? 'microphoneDenied' : 'dictationFailed');
    }
  };

  const finish = async (sessionId: string) => {
    set({ phase: 'recognizing' });
    try {
      await new Promise((resolve) => setTimeout(resolve, TAIL_MS));
      closeMicrophone?.();
      closeMicrophone = null;
      const text = await window.fidget.finishDictation();
      if (text) write(sessionId, text, true);
      // Words already shown stay when the last pass hears nothing.
      end(text || span.inserted ? null : 'dictationEmpty');
    } catch {
      end('dictationFailed');
    }
  };

  return {
    phase: 'idle',
    sessionId: null,
    caret: null,
    notice: null,
    toggle: (sessionId, at) => {
      if (get().phase === 'idle') {
        const draft = useSessions.getState().sessions[sessionId]?.draft ?? '';
        void start(
          sessionId,
          useAppSettings.getState().value?.dictationLanguage ?? 'en',
          at ?? draft.length,
        );
      } else {
        get().stop(sessionId);
      }
    },
    stop: (sessionId) => {
      const state = get();
      if (state.sessionId !== sessionId) return;
      // `start` sees the change once the microphone is open and lets it go.
      if (state.phase === 'starting') set({ phase: 'recognizing' });
      if (state.phase === 'recording') void finish(sessionId);
    },
    clearNotice: () => set({ notice: null }),
  };
});
