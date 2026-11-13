const DESCRIPTION_CHARS = 90;

/** The first sentence, cut short: some agent descriptions run for a paragraph. */
export function shortDescription(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const sentence = /^.*?[.!?](\s|$)/.exec(text)?.[0]?.trim() ?? text;
  return sentence.length > DESCRIPTION_CHARS
    ? `${sentence.slice(0, DESCRIPTION_CHARS - 1).trimEnd()}…`
    : sentence;
}
