/**
 * Finding text in a document or a converted view. Stops counting at {@link MAX_MATCHES}, so a
 * one-letter search in a large document answers at once.
 */

export const MAX_MATCHES = 10_000;

export interface FindOptions {
  matchCase?: boolean;
}

/**
 * Lowercase, each letter keeping its place: a few, such as İ, grow as they are lowered, which would
 * put every match after them one further along. Those stay as they are.
 */
function lower(text: string): string {
  const all = text.toLowerCase();
  if (all.length === text.length) return all;
  return text
    .replace(/\P{ASCII}/gu, (c) => {
      const low = c.toLowerCase();
      return low.length === c.length ? low : c;
    })
    .replace(/[A-Z]+/g, (s) => s.toLowerCase());
}

/** Offsets where `query` starts in `text`, in order, without overlaps. */
export function findInText(
  text: string,
  query: string,
  { matchCase = false }: FindOptions = {}
): number[] {
  if (!query) return [];
  const hay = matchCase ? text : lower(text);
  const needle = matchCase ? query : lower(query);
  const found: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && found.length < MAX_MATCHES;) {
    found.push(i);
    i = hay.indexOf(needle, i + needle.length);
  }
  return found;
}
