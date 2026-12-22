/** Numbers in the page's words, the same whatever the browser's language: the pages are English. */

/** `1,234`. */
export const formatCount = (n: number): string => n.toLocaleString("en-US");

/** `1 file`, `1,234 files`; `many` for a plural that is not the word and an s. */
export const plural = (n: number, one: string, many = one + "s"): string =>
  `${formatCount(n)} ${n === 1 ? one : many}`;
