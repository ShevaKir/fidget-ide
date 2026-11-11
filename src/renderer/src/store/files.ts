import { create } from 'zustand';

interface FileDraft {
  /** As read from disk or last saved. */
  saved: string;
  text: string;
}

interface FilesState {
  /** Kept outside the editor, so switching tabs does not lose edits. */
  drafts: Record<string, FileDraft>;
  load(path: string, text: string): void;
  edit(path: string, text: string): void;
  markSaved(path: string, text: string): void;
  forget(path: string): void;
}

export const useFiles = create<FilesState>((set) => ({
  drafts: {},
  load: (path, text) =>
    set((state) => ({ drafts: { ...state.drafts, [path]: { saved: text, text } } })),
  edit: (path, text) =>
    set((state) => {
      const draft = state.drafts[path];
      return draft ? { drafts: { ...state.drafts, [path]: { ...draft, text } } } : state;
    }),
  markSaved: (path, text) =>
    set((state) => {
      const draft = state.drafts[path];
      return draft ? { drafts: { ...state.drafts, [path]: { ...draft, saved: text } } } : state;
    }),
  forget: (path) =>
    set((state) => ({
      drafts: Object.fromEntries(Object.entries(state.drafts).filter(([key]) => key !== path)),
    })),
}));

export function isDirty(draft: FileDraft | undefined): boolean {
  return draft !== undefined && draft.text !== draft.saved;
}
