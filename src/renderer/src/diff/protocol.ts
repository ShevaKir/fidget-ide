/** Messages between the app window and the diff frame (0.2.5). */
export type DiffRequest =
  | {
      type: 'show';
      /** The last commit's text; null for a new file. */
      original: string | null;
      /** The disk's text; null for a deleted file. */
      modified: string | null;
      /** The highlighter's language, from `languageOf`; null shows plain text. */
      language: string | null;
      sideBySide: boolean;
    }
  | { type: 'layout'; sideBySide: boolean }
  /** Opens Monaco's find widget in the current version. */
  | { type: 'find' };

export type DiffReply = { type: 'ready' } | { type: 'shown'; changes: number };
