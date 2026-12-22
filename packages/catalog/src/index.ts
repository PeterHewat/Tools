/**
 * The app catalog: the single source of truth for what lives in this repo.
 *
 * Adding an app means adding one entry here and one folder under `apps/`.
 * The site index, each app's document head and manifest, and the build all read from this —
 * nothing about the list is maintained by hand in two places.
 */

export type AppStatus = "stable" | "beta" | "experiment";

export interface ToolsApp {
  /** URL segment and workspace folder name under `apps/`. */
  readonly slug: string;
  /** Display name. */
  readonly name: string;
  /**
   * What the app is in full, beside its name in the header ("JWT  JSON Web Token Debugger") when
   * the name alone is an abbreviation. Cut short, then hidden, as the header narrows.
   */
  readonly title?: string;
  /** One line, shown on the index card and used as the meta description. */
  readonly blurb: string;
  /** Longer description for the app's own page head. Falls back to `blurb`. */
  readonly description?: string;
  /** Inline SVG path data for the index card icon, drawn on a 24x24 grid. */
  readonly icon: string;
  readonly tags: readonly string[];
  /**
   * The app ships `public/art.svg`, a 320 x 320 picture shown across the top of its index card.
   * Its background should be translucent or absent, so it sits on the card in either theme.
   */
  readonly art?: boolean;
  /**
   * Widest screen (px) at which the header's start reduces from "‹ Tools  Name" to "‹": the
   * width the header needs with the words, so it collapses as soon as they stop fitting.
   * 720 when not given; false keeps the name and title at every width.
   */
  readonly compactHeader?: number | false;
  /**
   * Widest screen (px) at which "‹ Tools" alone reduces to "‹", the app's name staying beside
   * it: a step before `compactHeader`, for an app whose name in full needs the room.
   */
  readonly compactHome?: number;
  /** The app can show images from any site, so its security policy lets them load. */
  readonly webImages?: boolean;
  /** Production JavaScript gzip budgets in KiB; entry includes static module preloads. */
  readonly jsBudget?: { readonly entryGzip: number; readonly totalGzip: number };
  readonly status: AppStatus;
  /** Hidden from the index while false. Still built. */
  readonly listed: boolean;
}

export const APPS: readonly ToolsApp[] = [
  {
    slug: "svg",
    name: "SVG",
    blurb:
      "Trace images with a Bézier pen and shapes; combine, align, group and fill with gradients. A searchable library of drawings, exported as clean SVG or PNG.",
    description:
      "A single-page SVG tracing editor. Place reference images, draw over them with a Bézier pen and standard shapes, then export pure SVG with no raster embedded.",
    icon: "M6 18.5c3-10 6-13 8-13s2 3 0 6-5 4-7 4 8 1 11-4",
    tags: ["svg", "vector", "drawing", "tracing", "design"],
    art: true,
    compactHeader: 665,
    jsBudget: { entryGzip: 80, totalGzip: 210 },
    status: "stable",
    listed: true,
  },
  {
    slug: "json",
    name: "JSON",
    blurb:
      "Format, minify, fold and validate JSON, and fix almost-JSON. Convert it to YAML, CSV, TypeScript types or a JSON Schema.",
    icon: "M8 4C6 4 5.5 5 5.5 7v2.5C5.5 11 4.5 12 3.5 12c1 0 2 1 2 2.5V17c0 2 .5 3 2.5 3M16 4c2 0 2.5 1 2.5 3v2.5c0 1.5 1 2.5 2 2.5-1 0-2 1-2 2.5V17c0 2-.5 3-2.5 3",
    tags: ["json", "format", "validate", "fold", "convert", "developer"],
    art: true,
    compactHeader: 730,
    jsBudget: { entryGzip: 150, totalGzip: 150 },
    status: "stable",
    listed: true,
  },
  {
    slug: "jwt",
    name: "JWT",
    title: "JSON Web Token Debugger",
    blurb: "Decode, encode and verify JSON Web Tokens with HMAC, RSA, ECDSA and Ed25519.",
    icon: "M4 7h16v10H4zM8 7v10m8-10v10M6 4h12M6 20h12",
    tags: ["jwt", "token", "decode", "encode", "verify", "developer"],
    art: true,
    compactHeader: false,
    compactHome: 389,
    jsBudget: { entryGzip: 140, totalGzip: 140 },
    status: "stable",
    listed: true,
  },
  {
    slug: "codes",
    name: "Codes",
    blurb:
      "QR codes for links, Wi-Fi, contacts, events and more, with your colours, shapes, logo and frame; plus Code 128, EAN-13 and UPC-A barcodes.",
    icon: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6zM12 3v9H3m9 3v6m3-9h6",
    tags: ["qr", "barcode", "wifi", "vcard", "logo", "svg", "png", "print"],
    art: true,
    compactHeader: 268,
    jsBudget: { entryGzip: 22, totalGzip: 22 },
    status: "stable",
    listed: true,
  },
  {
    slug: "codec",
    name: "Codec",
    title: "UTF-8, Base64, URL and Hex Converter",
    blurb:
      "Convert UTF-8 text, Base64, Base64url, URL components and hex, with every byte visible.",
    icon: "M3 8h16l-4-4m4 4-4 4M21 16H5l4-4m-4 4 4 4",
    tags: ["base64", "hex", "url", "utf-8", "encoding", "developer"],
    art: true,
    compactHeader: false,
    compactHome: 467,
    jsBudget: { entryGzip: 135, totalGzip: 135 },
    status: "stable",
    listed: true,
  },
  {
    slug: "digests",
    name: "Digests",
    title: "SHA Hash and HMAC Calculator",
    blurb:
      "Hash text and files with every SHA at once, check an expected digest, and compute HMAC.",
    icon: "M9 3 7 21M17 3l-2 18M3 9h18M3 15h18",
    tags: ["hash", "sha", "digest", "hmac", "files", "developer"],
    art: true,
    compactHeader: false,
    compactHome: 435,
    jsBudget: { entryGzip: 135, totalGzip: 135 },
    status: "stable",
    listed: true,
  },
  {
    slug: "time",
    name: "Time",
    blurb:
      "Convert Unix timestamps and ISO dates across time zones, find a call time for people in several zones, and measure durations and ages.",
    icon: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2",
    tags: ["time", "timestamp", "timezone", "iso-8601", "meeting", "duration", "age"],
    art: true,
    compactHeader: 482,
    jsBudget: { entryGzip: 24, totalGzip: 24 },
    status: "stable",
    listed: true,
  },
  {
    slug: "tasks",
    name: "Tasks",
    blurb:
      "A to-do list where tasks can wait on others, showing only what can be done now. Ticking one off brings forward what waited on it.",
    description:
      "A phone-first to-do list kept in this browser. Tasks wait on other tasks in the same project; the list shows what is ready now, in one project or across all of them, and builds chains by typing. Tags group tasks, and the list can show only the ones that have every chosen tag.",
    icon: "M4 6l2 2 3.5-3.5M12.5 6.5H20M4 12l2 2 3.5-3.5M12.5 12.5H20M4.5 16.5h4v4h-4zM12.5 18.5H20",
    tags: ["tasks", "to-do", "projects", "dependencies", "checklist", "offline"],
    art: true,
    compactHeader: 425,
    jsBudget: { entryGzip: 24, totalGzip: 24 },
    status: "stable",
    listed: true,
  },
  {
    slug: "diff",
    name: "Diff",
    blurb: "Compare two texts or JSON documents, with clear changes and navigation.",
    icon: "M8 7V3h8l4 4v10h-4M4 7h12v14H4zM7.5 12h5M10 9.5v5M7.5 17h5",
    tags: ["diff", "compare", "text", "json", "developer"],
    art: true,
    compactHeader: 637,
    compactHome: 675,
    jsBudget: { entryGzip: 155, totalGzip: 155 },
    status: "stable",
    listed: true,
  },
  {
    slug: "notes",
    name: "Notes",
    blurb:
      "Write Markdown and keep a small collection of notes in this browser, with a live preview, search and .md export.",
    icon: "M6 3h8l5 5v13H6zM14 3v5h5M9 12h7M9 15.5h7M9 19h4",
    tags: ["notes", "markdown", "writing", "preview", "offline"],
    art: true,
    compactHeader: 599,
    webImages: true,
    jsBudget: { entryGzip: 169, totalGzip: 169 },
    status: "stable",
    listed: true,
  },
  {
    slug: "password",
    name: "Password",
    blurb:
      "Generate strong passwords, passphrases and PINs with your choice of length, characters and words.",
    icon: "M2 7h20v10H2zM7 10v4m-1.7-3 3.4 2m-3.4 0 3.4-2M12 10v4m-1.7-3 3.4 2m-3.4 0 3.4-2M17 10v4m-1.7-3 3.4 2m-3.4 0 3.4-2",
    tags: ["password", "passphrase", "pin", "generator", "random", "security"],
    art: true,
    compactHeader: 531,
    jsBudget: { entryGzip: 10, totalGzip: 36 },
    status: "stable",
    listed: true,
  },
  {
    slug: "magnet",
    name: "Magnet",
    blurb: "Inspect torrent files and convert infohashes and magnet links, v1, v2 and hybrid.",
    icon: "M5 3h5v9a2 2 0 0 0 4 0V3h5v9a7 7 0 0 1-14 0zM5 8h5m4 0h5",
    tags: ["magnet", "torrent", "infohash", "bittorrent", "developer"],
    art: true,
    compactHeader: 362,
    compactHome: 402,
    jsBudget: { entryGzip: 17, totalGzip: 17 },
    status: "stable",
    listed: true,
  },
  {
    slug: "certs",
    name: "Certs",
    title: "X.509 Certificate Inspector",
    blurb:
      "Inspect X.509 certificates, chains and signing requests, with each check labelled separately.",
    icon: "M13 17H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6M8 8h8M8 11h4M17 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM15.5 18.3 15 22l2-1 2 1-.5-3.7",
    tags: ["x509", "certificate", "tls", "pem", "csr", "developer"],
    art: true,
    compactHeader: false,
    compactHome: 421,
    jsBudget: { entryGzip: 158, totalGzip: 158 },
    status: "stable",
    listed: true,
  },
];

export function findApp(slug: string): ToolsApp | undefined {
  return APPS.find((a) => a.slug === slug);
}

export const listedApps = (): readonly ToolsApp[] => APPS.filter((a) => a.listed);
