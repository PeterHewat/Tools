/**
 * The security core of the preview: which destinations may become links or images, how entities
 * and escapes in them are decoded, and how headings get their IDs. Pure, no DOM.
 */

export const HEADING_PREFIX = "user-content-";

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  deg: "°",
  times: "×",
  middot: "·",
  bull: "•",
  euro: "€",
  pound: "£",
};

function codePoint(n: number): string {
  if (n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return "�";
  return String.fromCodePoint(n);
}

const ESCAPE = /\\([!-/:-@[-`{-~])/;
const ENTITY = /&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]+));/;

/** One left-to-right pass, so an escaped `&` is never read as the start of an entity. */
function decode(text: string, escapes: boolean, entities: boolean): string {
  const parts: string[] = [];
  if (escapes) parts.push(ESCAPE.source);
  if (entities) parts.push(ENTITY.source);
  if (!parts.length) return text;
  const re = new RegExp(parts.join("|"), "g");
  return text.replace(re, (match, ...g: (string | undefined)[]) => {
    // Groups: [escape?], decimal, hex, name — the escape group exists only when enabled.
    const [esc, dec, hex, name] = escapes ? g : [undefined, ...g];
    if (esc !== undefined) return esc;
    if (dec !== undefined) return codePoint(Number(dec));
    if (hex !== undefined) return codePoint(parseInt(hex, 16));
    if (name !== undefined) return Object.hasOwn(NAMED, name) ? NAMED[name]! : match;
    return match;
  });
}

/**
 * Escapes and entities in one pass, for link titles, destinations and text. Never chain
 * `decodeEscapes` and `decodeEntities`: the second would decode what the first produced
 * (`\\&amp;` or `&amp;#106;`).
 */
export function decodeInline(text: string): string {
  return decode(text, true, true);
}

/** Numeric entities and exactly the named ones the spec lists; any other stays as typed. */
export function decodeEntities(text: string): string {
  return decode(text, false, true);
}

/** CommonMark backslash escapes of ASCII punctuation. */
export function decodeEscapes(text: string): string {
  return decode(text, true, false);
}

/** The destination as CommonMark reads it: unescaped, entities decoded, brackets and edges gone. */
function normalize(destination: string): string {
  let s = decodeInline(destination).trim();
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  return s;
}

// ASCII controls anywhere; whitespace is only refused before the scheme's colon (below).
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function parse(s: string): URL | null {
  if (!s || CONTROL.test(s)) return null;
  const colon = s.indexOf(":");
  if (colon < 0 || /\s/.test(s.slice(0, colon))) return null;
  // `https:x` parses as absolute here but a browser resolves it against the page, and
  // `https:\\x` is `https://x` to a browser. Hold http(s) to `//` and no backslash, so the
  // string means the same to both.
  if (/^https?:/i.test(s) && (!/^https?:\/\//i.test(s) || s.includes("\\"))) return null;
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

/** The string to put in `href`, exactly as checked, or null when it must not be a link. */
export function safeHref(destination: string): string | null {
  const s = normalize(destination);
  if (s.startsWith("#")) return CONTROL.test(s) ? null : s;
  const url = parse(s);
  if (!url) return null;
  return url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:"
    ? s
    : null;
}

export type ImageSource =
  | { kind: "inline"; src: string }
  | { kind: "web"; src: string; host: string }
  | { kind: "blocked"; href: string; host: string }
  | { kind: "none" };

const INLINE_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif)(?:;base64)?,/i;

export function imageSource(destination: string, showWeb: boolean): ImageSource {
  const s = normalize(destination);
  if (!s || CONTROL.test(s)) return { kind: "none" };
  if (INLINE_IMAGE.test(s)) return { kind: "inline", src: s };
  const url = parse(s);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || !url.host) {
    return { kind: "none" };
  }
  return showWeb
    ? { kind: "web", src: s, host: url.host }
    : { kind: "blocked", href: s, host: url.host };
}

/** A heading's ID without the prefix; `taken` counts slugs seen so repeats get -1, -2. */
export function headingSlug(text: string, taken: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .replace(/ /g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "");
  if (!taken.has(base)) {
    taken.set(base, 0);
    return base;
  }
  let n = taken.get(base)!;
  let slug: string;
  do slug = `${base}-${++n}`;
  while (taken.has(slug));
  taken.set(base, n);
  taken.set(slug, 0);
  return slug;
}
