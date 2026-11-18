import { create } from 'zustand';

interface ProjectState {
  /** The project folder, absolute; empty in the launcher. */
  root: string;
}

export const useProject = create<ProjectState>(() => ({ root: '' }));

export function useProjectRoot(): string {
  return useProject((state) => state.root);
}
