import { create } from 'zustand';
import {
  DICTATION_SAMPLE_RATE,
  MAX_DICTATION_SECONDS,
  type DictationLanguage,
} from '../../../shared/dictation';
import { openMicrophone } from '../dictation/microphone';
import { useAppSettings } from './appSettings';

export type DictationNotice = 'microphoneDenied' | 'dictationEmpty' | 'dictationFailed';

/** People press Stop on the last syllable; the sound still on its way is worth the wait. */
const TAIL_MS = 250;

interface DictationState {
  /** One microphone per window, so one dictation. */
  phase: 'idle' | 'starting' | 'recording' | 'recognizing';
  /** Whose prompt the text goes to. */
  sessionId: string | null;
  /** Waits here until the prompt box of its session takes it. */
  result: { sessionId: string; text: string } | null;
  notice: { sessionId: string; kind: DictationNotice } | null;
  toggle(sessionId: string): void;
  /** Ends the recording of this session, if there is one, and recognizes it. */
  stop(sessionId: string): void;
  clearNotice(): void;
}

let closeMicrophone: (() => void) | null = null;

export const useDictation = create<DictationState>((set, get) => {
  const end = (notice: DictationNotice | null) => {
    closeMicrophone?.();
    closeMicrophone = null;
    const { sessionId } = get();
    set({
      phase: 'idle',
      sessionId: null,
      notice: notice && sessionId ? { sessionId, kind: notice } : null,
    });
  };

  const start = async (sessionId: string, language: DictationLanguage) => {
    set({ phase: 'starting', sessionId, notice: null });
    try {
      if ((await window.fidget.startDictation(language)) === 'denied') {
        end('microphoneDenied');
        return;
      }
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
      if (text) set({ result: { sessionId, text } });
      end(text ? null : 'dictationEmpty');
    } catch {
      end('dictationFailed');
    }
  };

  return {
    phase: 'idle',
    sessionId: null,
    result: null,
    notice: null,
    toggle: (sessionId) => {
      if (get().phase === 'idle') {
        void start(sessionId, useAppSettings.getState().value?.dictationLanguage ?? 'en');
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
