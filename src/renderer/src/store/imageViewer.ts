import { create } from 'zustand';

interface ImageViewerStore {
  /** The picture shown over the window, or null. */
  url: string | null;
  title: string | null;
  show(url: string, title?: string): void;
  close(): void;
}

/** Kept apart from the stream: a row that scrolls away must not close its picture. */
export const useImageViewer = create<ImageViewerStore>((set) => ({
  url: null,
  title: null,
  show: (url, title) => set({ url, title: title ?? null }),
  close: () => set({ url: null }),
}));
