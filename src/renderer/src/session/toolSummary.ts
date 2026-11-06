export interface ToolSummary {
  target: string;
  added?: number;
  removed?: number;
}

const lineCount = (text: string) => (text === '' ? 0 : text.split('\n').length);

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Picks what a tool row shows: the file, command or pattern, plus line changes for edits. */
export function summarizeTool(name: string, input: unknown): ToolSummary {
  const fields = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const target =
    text(fields['file_path']) ||
    text(fields['command']) ||
    text(fields['pattern']) ||
    text(fields['description']) ||
    text(fields['url']) ||
    text(fields['query']);

  if (name === 'Write') return { target, added: lineCount(text(fields['content'])) };
  if (name === 'Edit') {
    return {
      target,
      added: lineCount(text(fields['new_string'])),
      removed: lineCount(text(fields['old_string'])),
    };
  }
  return { target };
}
