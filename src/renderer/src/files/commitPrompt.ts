/**
 * What "Commit with agent" sends to the session (D-117). English and as short as
 * possible: it costs tokens on every use, and the agent writes the message itself.
 */
export function commitPrompt(paths: string[], message: string): string {
  const what = paths.length > 0 ? `Commit only: ${paths.join(', ')}.` : 'Commit all changes.';
  const text = message.trim();
  return text ? `${what} Message: ${text}` : what;
}
