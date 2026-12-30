export type CompletionKind = 'file' | 'command';

export interface CompletionToken {
  kind: CompletionKind;
  query: string;
  /** Where the trigger character sits in the text. */
  start: number;
}

/** Finds an unfinished @file or /command right before the caret. */
export function findCompletionToken(text: string, caret: number): CompletionToken | null {
  const before = text.slice(0, caret);
  const file = /(?:^|\s)@([^\s]*)$/.exec(before);
  if (file) {
    const query = file[1] ?? '';
    return { kind: 'file', query, start: caret - query.length - 1 };
  }
  // Commands only work at the very start of a message.
  const command = /^\/([^\s]*)$/.exec(before);
  if (command) return { kind: 'command', query: command[1] ?? '', start: 0 };
  return null;
}

const MAX_SUGGESTIONS = 8;

export function filterSuggestions(items: string[], query: string): string[] {
  const needle = query.toLowerCase();
  const starts = items.filter((item) => item.toLowerCase().startsWith(needle));
  const contains = items.filter(
    (item) => item.toLowerCase().includes(needle) && !item.toLowerCase().startsWith(needle),
  );
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
}

export function applyCompletion(
  text: string,
  caret: number,
  token: CompletionToken,
  value: string,
): { text: string; caret: number } {
  const trigger = token.kind === 'file' ? '@' : '/';
  const inserted = `${trigger}${value} `;
  return {
    text: text.slice(0, token.start) + inserted + text.slice(caret),
    caret: token.start + inserted.length,
  };
}

/** Puts a mention or dictated words at the caret, apart from the words around it. */
export function insertText(
  text: string,
  caret: number,
  value: string,
): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const gap = before === '' || /\s$/.test(before) ? '' : ' ';
  return {
    text: `${before}${gap}${value} ${text.slice(caret).replace(/^ /, '')}`,
    caret: before.length + gap.length + value.length + 1,
  };
}

/** Where the dictated words stand in the draft, with the spaces put around them. */
export interface DictatedSpan {
  at: number;
  inserted: string;
}

/** Puts dictated words into the draft in place of their earlier version (D-176). */
export function replaceDictated(
  draft: string,
  span: DictatedSpan,
  value: string,
): { text: string; span: DictatedSpan; caret: number } {
  let { at, inserted } = span;
  if (draft.slice(at, at + inserted.length) !== inserted) {
    // Something else changed the draft meanwhile, such as a mention put before the words.
    const moved = draft.indexOf(inserted);
    at = moved === -1 ? draft.length : moved;
    if (moved === -1) inserted = '';
  }
  at = Math.min(at, draft.length);
  const rest = draft.slice(0, at) + draft.slice(at + inserted.length);
  const next = insertText(rest, at, value);
  return {
    text: next.text,
    span: { at, inserted: next.text.slice(at, next.caret) },
    caret: next.caret,
  };
}
