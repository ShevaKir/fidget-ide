import { create } from 'zustand';
import type { ArtifactsState, ProjectArtifact } from '../../../shared/ipc';

interface ArtifactsStore extends ArtifactsState {
  loaded: boolean;
  /** Pictures read so far, by link, with the time each was taken. */
  pictures: Record<string, { at: number; image: string }>;
  loadPicture(url: string): Promise<void>;
  /** Being deleted now, by link: it takes a few seconds. */
  deleting: Record<string, true>;
  /** Why the last deletion failed, by link. */
  errors: Record<string, string>;
  /** Waits for the user to confirm its deletion. */
  pendingDelete: ProjectArtifact | null;
  askDelete(url: string): void;
  cancelDelete(): void;
  refresh(): Promise<void>;
  remove(url: string): Promise<void>;
  hide(url: string): Promise<void>;
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([item]) => item !== key));
}

/** Electron puts its own words around an error from main. */
function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export const useArtifacts = create<ArtifactsStore>((set, get) => ({
  artifacts: [],
  deleted: [],
  snapshots: {},
  pictures: {},
  loaded: false,
  deleting: {},
  errors: {},
  pendingDelete: null,

  askDelete: (url) =>
    set((state) => ({ pendingDelete: state.artifacts.find((item) => item.url === url) ?? null })),
  cancelDelete: () => set({ pendingDelete: null }),

  refresh: async () => set({ ...(await window.fidget.listArtifacts()), loaded: true }),

  loadPicture: async (url) => {
    const at = get().snapshots[url];
    if (at === undefined || get().pictures[url]?.at === at) return;
    const image = await window.fidget.getArtifactSnapshot(url);
    if (image) set((state) => ({ pictures: { ...state.pictures, [url]: { at, image } } }));
  },

  remove: async (url) => {
    if (get().deleting[url]) return;
    set((state) => ({
      deleting: { ...state.deleting, [url]: true },
      errors: omit(state.errors, url),
    }));
    try {
      await window.fidget.deleteArtifact(url);
    } catch (error) {
      set((state) => ({ errors: { ...state.errors, [url]: errorText(error) } }));
    } finally {
      set((state) => ({ deleting: omit(state.deleting, url) }));
    }
  },

  hide: async (url) => {
    await window.fidget.hideArtifact(url);
    set((state) => ({ errors: omit(state.errors, url) }));
  },
}));

export function connectArtifacts(): () => void {
  const disconnect = window.fidget.onArtifactsChanged((state) => useArtifacts.setState(state));
  // Cards of a reopened session ask it whether their page still exists.
  void useArtifacts.getState().refresh();
  return disconnect;
}
