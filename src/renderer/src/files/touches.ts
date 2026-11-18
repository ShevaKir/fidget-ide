import type { ToolItem, TranscriptItem } from '../../../shared/agent/transcript';

/** Tools that write a file and the input field that names it. */
const WRITING_TOOLS: Record<string, string> = {
  Write: 'file_path',
  Edit: 'file_path',
  MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path',
};

function writtenPath(item: ToolItem): string | null {
  const field = WRITING_TOOLS[item.name];
  if (!field || typeof item.input !== 'object' || item.input === null) return null;
  const value = (item.input as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : null;
}

/** The agent reports absolute paths; the tree uses project-relative ones with `/`. */
export function toProjectPath(root: string, file: string): string | null {
  const normalize = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalize(root);
  const target = normalize(file);
  if (!target.startsWith(`${base}/`)) return null;
  return target.slice(base.length + 1);
}

function collect(items: TranscriptItem[] | ToolItem[], found: Set<string>): void {
  for (const item of items) {
    if (item.kind !== 'tool') continue;
    const file = writtenPath(item);
    if (file) found.add(file);
    if (item.children) collect(item.children, found);
  }
}

/** Project files each session wrote, including through its subagents. */
export function touchedFiles(root: string, items: TranscriptItem[]): string[] {
  const found = new Set<string>();
  collect(items, found);
  return [...found].flatMap((file) => {
    const relative = toProjectPath(root, file);
    return relative ? [relative] : [];
  });
}

export interface Touches {
  /** File to the sessions that wrote it, in the order of the sessions given. */
  files: Map<string, string[]>;
  /** Folders that hold a file two sessions wrote, so a collapsed folder still warns. */
  overlapFolders: Set<string>;
}

export function indexTouches(sessions: { id: string; files: string[] }[]): Touches {
  const files = new Map<string, string[]>();
  for (const session of sessions) {
    for (const file of session.files) files.set(file, [...(files.get(file) ?? []), session.id]);
  }
  const overlapFolders = new Set<string>();
  for (const [file, ids] of files) {
    if (ids.length < 2) continue;
    const parts = file.split('/');
    for (let index = 1; index < parts.length; index += 1) {
      overlapFolders.add(parts.slice(0, index).join('/'));
    }
  }
  return { files, overlapFolders };
}
