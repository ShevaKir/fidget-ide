/**
 * `-p` turns artifacts off unless the first variable is set; the CLI names it in its own hint
 * but not in the documentation, so a live test watches it (D-169). The second keeps the CLI
 * from opening a browser: the card in the stream has a button for that. Settings that turn
 * artifacts off, the user's or the organization's, still win.
 */
export const ARTIFACT_ENV = {
  CLAUDE_CODE_ARTIFACT: '1',
  CLAUDE_CODE_ARTIFACT_AUTO_OPEN: '0',
};
