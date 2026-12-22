/**
 * The one place SVG markup from outside - a file, a drop, a paste, the SVG panel - is parsed.
 *
 * Code scanning flags this parse as XSS and as an XML bomb; neither applies, and the alerts are
 * dismissed with this comment as the reason. Keep the parse here so that dismissal still matches:
 * - `DOMParser` builds a detached document. Its scripts and event handlers never run, and the
 *   importer only reads values out of it (numbers, `#rrggbb` colours, names and text that are
 *   escaped wherever shown); none of its markup is put into the page.
 * - Entities can only be declared inside a DOCTYPE's brackets. One without them, which many
 *   editors write to name the SVG DTD, is taken out; any other, and any stray `<!ENTITY`, is
 *   refused, checked on the text that is then parsed. That rules out entity expansion.
 */
const PLAIN_DOCTYPE = /<!DOCTYPE(?:[^<>[\]"']|"[^"<]*"|'[^'<]*')*>/i;

/**
 * What is wrong and where, from the page the browser writes in place of a document it cannot read.
 * Chromium and Safari give it an element of its own between two headings; Firefox writes the
 * reason and the place on separate lines.
 */
export function parserMessage(err: Element): string {
  const text = (err.querySelector("div") ?? err).textContent ?? "";
  const reason = /XML Parsing Error: ([^\n]*)/.exec(text)?.[1];
  const place = /Line Number (\d+), Column (\d+)/.exec(text);
  if (reason && place) return `error on line ${place[1]} at column ${place[2]}: ${reason}`;
  return /(?:error on )?line \d+[^\n]*/i.exec(text)?.[0] ?? "Invalid SVG";
}

export function parseSvg(source: string): Document {
  // Blanked rather than cut, so an error still names the line it is on.
  const text = source.replace(PLAIN_DOCTYPE, (doctype) => doctype.replace(/[^\n]/g, " "));
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    throw new Error("SVG with a DOCTYPE that declares entities is not supported");
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const err = doc.querySelector("parsererror");
  if (err) throw new Error(parserMessage(err));
  return doc;
}
