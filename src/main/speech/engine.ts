// Speech recognition with tinyasr (D-174): its C API, compiled to WebAssembly, runs in a
// worker. The header is include/tinyasr.h in https://github.com/dkaraush/tinyasr.
import { z } from 'zod';
import {
  DICTATION_SAMPLE_RATE,
  spokenLanguages,
  type SpokenLanguage,
} from '../../shared/dictation';

interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(size: number): number;
  tinyasr_dealloc(pointer: number, size: number): void;
  tinyasr_load(
    model: number,
    modelSize: number,
    vad: number,
    vadSize: number,
    error: number,
    errorSize: number,
  ): number;
  tinyasr_file_new(
    models: number,
    language: number,
    beam: number,
    error: number,
    errorSize: number,
  ): number;
  tinyasr_file_set_context(
    file: number,
    title: number,
    description: number,
    caption: number,
    score: number,
  ): void;
  tinyasr_file_push(file: number, samples: number, count: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
  tinyasr_session_new(
    models: number,
    language: number,
    clock: number,
    beam: number,
    lowCpu: number,
    error: number,
    errorSize: number,
  ): number;
  tinyasr_session_set_context(
    session: number,
    title: number,
    description: number,
    caption: number,
    score: number,
  ): void;
  tinyasr_session_push(session: number, samples: number, count: number): number;
  tinyasr_session_free(session: number): void;
  tinylid_load(model: number, size: number): number;
  tinylid_set_vad(detector: number, vad: number, size: number): number;
  tinylid_speech(detector: number, samples: number, count: number, out: number): bigint;
  tinylid_detect(
    detector: number,
    samples: number,
    count: number,
    candidates: number,
    language: number,
    languageSize: number,
    probability: number,
  ): number;
}

export interface EngineFiles {
  wasm: Uint8Array<ArrayBuffer>;
  model: Uint8Array;
  vad: Uint8Array;
  /** Tells languages apart; only for `detect`. */
  detector?: Uint8Array;
}

/** `start` and `end` are seconds from the beginning of the audio. */
export interface Word {
  text: string;
  start: number;
  end: number;
}

const spokenLanguageSchema = z.enum(spokenLanguages);
const wordsSchema = z.array(z.object({ text: z.string(), start: z.number(), end: z.number() }));

const textsSchema = z.array(z.object({ text: z.string() }));
const liveEventsSchema = z.array(
  z.object({
    type: z.string(),
    words: textsSchema.optional(),
    open: textsSchema.optional(),
    tail: textsSchema.optional(),
  }),
);

const ERROR_SIZE = 512;
const CODE_SIZE = 32;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** One pass over a recording: audio goes in by pieces, finished words come out. */
export interface Pass {
  push(samples: Float32Array): Word[];
  /** The last words; the pass cannot be used after it. */
  finish(): Word[];
}

/** Rough text while the user still speaks; its last words change as more is heard. */
export interface LivePass {
  /** Everything heard so far. */
  push(samples: Float32Array): string;
  free(): void;
}

export class SpeechEngine {
  private constructor(
    private readonly wasm: Exports,
    private readonly models: number,
    private readonly error: number,
    private readonly detector: number,
  ) {}

  static async load(files: EngineFiles): Promise<SpeechEngine> {
    const { instance } = await WebAssembly.instantiate(files.wasm, {
      env: { now: () => performance.now() / 1000 },
    });
    const wasm = instance.exports as unknown as Exports;
    const error = wasm.tinyasr_alloc(ERROR_SIZE);
    const model = copyIn(wasm, files.model);
    const vad = copyIn(wasm, files.vad);
    const models = wasm.tinyasr_load(
      model,
      files.model.length,
      vad,
      files.vad.length,
      error,
      ERROR_SIZE,
    );
    let detector = 0;
    if (files.detector) {
      const data = copyIn(wasm, files.detector);
      detector = wasm.tinylid_load(data, files.detector.length);
      wasm.tinyasr_dealloc(data, files.detector.length);
      if (!detector || wasm.tinylid_set_vad(detector, vad, files.vad.length) !== 0) {
        throw new Error('Language detector: the file is broken');
      }
    }
    // The library keeps its own copy.
    wasm.tinyasr_dealloc(model, files.model.length);
    wasm.tinyasr_dealloc(vad, files.vad.length);
    if (!models) throw new Error(`Speech model: ${readString(wasm, error)}`);
    return new SpeechEngine(wasm, models, error, detector);
  }

  /** `beam` 1 is greedy, 4 the library's default; `terms` are words to prefer when in doubt. */
  start(language: string, beam: number, terms: string): Pass {
    const { wasm } = this;
    const file = this.withString(language, (pointer) =>
      wasm.tinyasr_file_new(this.models, pointer, beam, this.error, ERROR_SIZE),
    );
    if (!file) throw new Error(`Speech recognition: ${readString(wasm, this.error)}`);
    if (terms) {
      this.withString(terms, (pointer) => wasm.tinyasr_file_set_context(file, pointer, 0, 0, 0));
    }
    const drain = (): Word[] => {
      const words: Word[] = [];
      for (let next = wasm.tinyasr_file_next(file); next; next = wasm.tinyasr_file_next(file)) {
        words.push(...wordsSchema.parse(JSON.parse(readString(wasm, next))));
      }
      return words;
    };
    return {
      push: (samples) => {
        const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
        const pointer = copyIn(wasm, bytes);
        wasm.tinyasr_file_push(file, pointer, samples.length);
        wasm.tinyasr_dealloc(pointer, bytes.length);
        return drain();
      },
      finish: () => {
        wasm.tinyasr_file_finish(file);
        const words = drain();
        wasm.tinyasr_file_free(file);
        return words;
      },
    };
  }

  startLive(language: string, terms: string): LivePass {
    const { wasm } = this;
    const session = this.withString(language, (pointer) =>
      wasm.tinyasr_session_new(this.models, pointer, 0, 1, 0, this.error, ERROR_SIZE),
    );
    if (!session) throw new Error(`Speech recognition: ${readString(wasm, this.error)}`);
    this.withString(terms, (pointer) =>
      wasm.tinyasr_session_set_context(session, pointer, 0, 0, 0),
    );
    const committed: string[] = [];
    let open: string[] = [];
    return {
      push: (samples) => {
        const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
        const pointer = copyIn(wasm, bytes);
        const events = wasm.tinyasr_session_push(session, pointer, samples.length);
        const parsed = liveEventsSchema.parse(JSON.parse(readString(wasm, events)));
        wasm.tinyasr_dealloc(pointer, bytes.length);
        for (const { type, words = [], open: sure = [], tail = [] } of parsed) {
          if (type === 'commit') {
            committed.push(...words.map((word) => word.text));
            open = [];
          } else if (type === 'partial') {
            open = [...sure, ...tail].map((word) => word.text);
          }
        }
        return [...committed, ...open].join(' ').trim();
      },
      free: () => wasm.tinyasr_session_free(session),
    };
  }

  /** The language of the sound and the seconds of speech in it; null when nobody speaks. */
  detect(samples: Float32Array): { language: SpokenLanguage; speech: number } | null {
    const { wasm, detector } = this;
    if (!detector) throw new Error('The language detector is not loaded');
    if (samples.length === 0) return null;
    const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
    const sound = copyIn(wasm, bytes);
    const scratch = wasm.tinyasr_alloc(bytes.length);
    const code = wasm.tinyasr_alloc(CODE_SIZE);
    try {
      const speech = Number(wasm.tinylid_speech(detector, sound, samples.length, scratch));
      const found = this.withString(spokenLanguages.join(','), (candidates) =>
        wasm.tinylid_detect(detector, sound, samples.length, candidates, code, CODE_SIZE, 0),
      );
      if (speech <= 0 || found !== 1) return null;
      return {
        language: spokenLanguageSchema.parse(readString(wasm, code)),
        speech: speech / DICTATION_SAMPLE_RATE,
      };
    } finally {
      wasm.tinyasr_dealloc(sound, bytes.length);
      wasm.tinyasr_dealloc(scratch, bytes.length);
      wasm.tinyasr_dealloc(code, CODE_SIZE);
    }
  }

  private withString<T>(value: string, use: (pointer: number) => T): T {
    const bytes = encoder.encode(`${value}\0`);
    const pointer = copyIn(this.wasm, bytes);
    try {
      return use(pointer);
    } finally {
      this.wasm.tinyasr_dealloc(pointer, bytes.length);
    }
  }
}

// `memory.buffer` is replaced when the heap grows, so every access takes it anew.
function copyIn(wasm: Exports, bytes: Uint8Array): number {
  const pointer = wasm.tinyasr_alloc(bytes.length);
  new Uint8Array(wasm.memory.buffer).set(bytes, pointer);
  return pointer;
}

function readString(wasm: Exports, pointer: number): string {
  const memory = new Uint8Array(wasm.memory.buffer);
  return decoder.decode(memory.subarray(pointer, memory.indexOf(0, pointer)));
}
