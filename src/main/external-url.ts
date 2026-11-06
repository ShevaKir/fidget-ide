/** Agent output is untrusted, so links may only leave the app over these protocols. */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function isExternalUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(value).protocol);
  } catch {
    return false;
  }
}
