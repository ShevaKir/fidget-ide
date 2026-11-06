export type RequestPreview =
  { kind: 'text'; text: string } | { kind: 'diff'; removed: string; added: string } | null;

function field(input: unknown, name: string): string {
  const value = (input as Record<string, unknown> | null)?.[name];
  return typeof value === 'string' ? value : '';
}

/** Shows what an action would do, so approval is not given blindly. */
export function requestPreview(tool: string, input: unknown): RequestPreview {
  if (tool === 'Write') return { kind: 'text', text: field(input, 'content') };
  if (tool === 'Edit') {
    return {
      kind: 'diff',
      removed: field(input, 'old_string'),
      added: field(input, 'new_string'),
    };
  }
  return null;
}

/** Descriptions often only repeat the file name shown next to them. */
export function usefulDescription(description: string | undefined, target: string): string | null {
  if (!description || target.endsWith(description)) return null;
  return description;
}
