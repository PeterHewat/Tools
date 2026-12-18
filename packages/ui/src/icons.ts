/**
 * The icons every Tools app draws the same: one set, so Help, Search, Copy and the rest look
 * alike wherever they appear.
 *
 * Each is the inside of a 24 × 24 `<svg>`, with its paint on the elements themselves, so it draws
 * the same inline or as a sprite `<symbol>`, whatever the page's CSS says about fill and stroke.
 * In a page's markup, an empty `<svg data-ui-icon="help"></svg>` (or `<symbol>`) is filled in
 * at build time by `withIcons` (see vite.ts); code that builds buttons uses `iconSvg`.
 *
 * Imported by the Vite config as well as by pages, so it imports nothing.
 */

const LINE =
  'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** Stroked outlines, plus the odd filled dot. */
const line = (inner: string, dots = "") => `<g ${LINE}>${inner}</g>${dots}`;
const dot = (cx: number, cy: number, r: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;

export const ICONS = {
  help: line(
    '<path d="M8.6 8.8a3.5 3.5 0 1 1 4.7 3.3c-.9.4-1.3 1-1.3 1.9v.6"/>',
    dot(12, 18.4, 1.3)
  ),
  search: line('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/>'),
  /** Open a file or Import: up, into the app. Download or Export: down, to this device. */
  import: line('<path d="M12 15V3M7 8l5-5 5 5M5 21h14"/>'),
  export: line('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  copy: line(
    '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'
  ),
  trash: line(
    '<path d="M3 6h18M5 6v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>'
  ),
  /** Back to how it started (Codes' design, Password's symbols), where nothing is deleted. */
  reset: line('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4M3.5 3.5v4.9h4.9"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  close: line('<path d="M6 6l12 12M18 6 6 18"/>'),
  settings: line(
    '<path d="M18.99 10.26 21.35 10.33 21.35 13.67 18.99 13.74 18.17 15.71 19.79 17.43 17.43 19.79 15.71 18.17 13.74 18.99 13.67 21.35 10.33 21.35 10.26 18.99 8.29 18.17 6.57 19.79 4.21 17.43 5.83 15.71 5.01 13.74 2.65 13.67 2.65 10.33 5.01 10.26 5.83 8.29 4.21 6.57 6.57 4.21 8.29 5.83 10.26 5.01 10.33 2.65 13.67 2.65 13.74 5.01 15.71 5.83 17.43 4.21 19.79 6.57 18.17 8.29Z"/><circle cx="12" cy="12" r="3"/>'
  ),
  more: dot(5, 12, 1.7) + dot(12, 12, 1.7) + dot(19, 12, 1.7),
  "chevron-up": line('<path d="M6 15l6-6 6 6"/>'),
  "chevron-down": line('<path d="M6 9l6 6 6-6"/>'),
  "chevron-right": line('<path d="M9 6l6 6-6 6"/>'),
  "expand-all": line('<path d="M17 16l-5 5-5-5M7 8l5-5 5 5"/>'),
  "collapse-all": line('<path d="M7 20l5-5 5 5M17 4l-5 5-5-5"/>'),
  /** The theme switch shows the theme it switches to (see theme.ts). */
  sun: line(
    '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>'
  ),
  moon: line('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  /** What a code holds (the Codes app's types, and the marks it can place in a QR code). */
  link: line(
    '<path d="M10 13.5a4.5 4.5 0 0 0 6.8.5l2.9-2.9a4.6 4.6 0 0 0-6.5-6.5l-1.4 1.4"/><path d="M14 10.5a4.5 4.5 0 0 0-6.8-.5l-2.9 2.9a4.6 4.6 0 0 0 6.5 6.5l1.4-1.4"/>'
  ),
  text: line('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  sidebar: line('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
  columns: line('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  eye: line(
    '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  ),
  mail: line('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  phone: line(
    '<path d="M21 16.5v3a2 2 0 0 1-2.2 2A18 18 0 0 1 2.5 5.2 2 2 0 0 1 4.5 3h3a2 2 0 0 1 2 1.6l.6 2.9a2 2 0 0 1-.6 1.8l-1.3 1.3a14 14 0 0 0 5.2 5.2l1.3-1.3a2 2 0 0 1 1.8-.6l2.9.6a2 2 0 0 1 1.6 2z"/>'
  ),
  message: line('<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  chat: line(
    '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.6a8.5 8.5 0 1 1 15.6-4.4z"/>'
  ),
  wifi: line(
    '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 15.8a4.8 4.8 0 0 1 6.4 0"/>',
    dot(12, 19.2, 1.4)
  ),
  contact: line(
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10.5" r="2.5"/><path d="M5.5 16.5a3.5 3.5 0 0 1 7 0M15 9h3M15 13h3"/>'
  ),
  calendar: line(
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
  ),
  /** A certificate with its seal: the Certs app's own mark. */
  certificate: line(
    '<path d="M13 17H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6M8 8h8M8 11h4"/><circle cx="17" cy="16" r="2.5"/><path d="M15.5 18.3 15 22l2-1 2 1-.5-3.7"/>'
  ),
  barcode: line('<path d="M3 5v14M6.5 5v14M10 5v14M13 5v14M17 5v14M21 5v14"/>'),
  /** Pick a colour from what is on screen (the colour picker). */
  dropper: line(
    '<path d="M14 6l4 4M16.5 3.5a2.1 2.1 0 013 3L18 8l-2-2 .5-2.5zM15 7l-9 9-1.5 4.5L9 19l9-9"/>'
  ),
  image: line(
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'
  ),
  /** The Digests and Codec app icons, for the links between them. */
  hash: line('<path d="M9 3 7 21M17 3l-2 18M3 9h18M3 15h18"/>'),
  convert: line('<path d="M3 8h16l-4-4m4 4-4 4M21 16H5l4-4m-4 4 4 4"/>'),
  /** The handle a row is dragged by (Tasks). */
  grip: line('<path d="M9 6h0m6 0h0M9 12h0m6 0h0M9 18h0m6 0h0" stroke-width="3.2"/>'),
  /** Rename (Tasks' tags). */
  edit: line('<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  /** Move a task to the top (Tasks). */
  "to-top": line('<path d="M5 4h14M12 20V9M7 13l5-5 5 5"/>'),
  /** A note pinned above the others (Notes). */
  pin: line('<path d="M12 16v5M8 3h8M10 3v6l-3 3v2h10v-2l-3-3V3"/>'),
} as const;

export type IconName = keyof typeof ICONS;

const isIconName = (name: string): name is IconName => Object.hasOwn(ICONS, name);

/** An icon as an element, for code that builds its own buttons. */
export function iconSvg(name: IconName, className = ""): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  if (className) svg.setAttribute("class", className);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name];
  return svg;
}

/** The attribute that asks the build to draw an icon into an empty `<svg>` or `<symbol>`. */
const ICON_ATTR = "data-ui-icon";

/**
 * Fills every empty `<svg data-ui-icon="…">` and `<symbol data-ui-icon="…">` in a page with its
 * icon, giving it the icon's viewBox where it has none. An unknown name fails the build rather
 * than shipping a blank button.
 */
export function withIcons(html: string, sprite?: string): string {
  const marker = "<!-- tools:icons -->";
  if (html.includes(marker)) {
    if (!sprite) throw new Error("This page needs its app icon sprite at src/icons.svg");
    html = html.replace(marker, sprite);
  }
  // A scan in steps, each a pattern with a single unbounded part, rather than one pattern for the
  // whole element: that one could backtrack for a long time over a tag repeating the attribute.
  let out = "";
  let done = 0;
  for (const open of html.matchAll(/<(svg|symbol)\b([^>]*)>/g)) {
    const [whole, tag, attrs] = open as unknown as [string, string, string];
    const name = /\sdata-ui-icon="([^"]*)"/.exec(attrs)?.[1];
    if (name === undefined) continue;
    // Only an empty element is filled: nothing but white space before its closing tag, which may
    // hold white space itself (`</svg\n>`, as Prettier wraps a tag between inline elements).
    const start = open.index + whole.length;
    const lt = html.indexOf("<", start);
    const close = lt < 0 ? null : new RegExp(`^</${tag}\\s*>`).exec(html.slice(lt, lt + 64));
    if (!close || html.slice(start, lt).trim()) continue;
    if (!isIconName(name)) throw new Error(`Unknown icon "${name}" in ${ICON_ATTR}`);
    const box = /\sviewBox=/.test(attrs) ? "" : ' viewBox="0 0 24 24"';
    out += `${html.slice(done, open.index)}<${tag}${attrs}${box}>${ICONS[name]}</${tag}>`;
    done = lt + close[0].length;
  }
  return out + html.slice(done);
}
