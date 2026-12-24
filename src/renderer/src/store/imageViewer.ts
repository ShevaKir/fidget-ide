import { create } from 'zustand';

interface ImageViewerStore {
  /** The picture shown over the window, or null. */
  url: string | null;
  show(url: string): void;
  close(): void;
}

/** Kept apart from the stream: a row that scrolls away must not close its picture. */
export const useImageViewer = create<ImageViewerStore>((set) => ({
  url: null,
  show: (url) => set({ url }),
  close: () => set({ url: null }),
}));
