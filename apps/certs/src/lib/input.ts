/**
 * The input, split into blocks: PEM, JSON `x5c` strings and JWK Sets, or bare Base64 when there is
 * neither. Each block keeps where it is in the text, so notes, highlights and errors land on it.
 * A PKCS #7 bundle is one block and as many entries as it holds certificates.
 */

import { fromBase64, toBase64 } from "@tools/bytes";
import { DerError, TAG, parseDer } from "./der.js";
import { readBundle } from "./pkcs7.js";
import {
  describeParsed,
  parseCertificate,
  parseRequest,
  structureOf,
  type Certificate,
  type Request,
} from "./x509.js";

export type BlockKind = "certificate" | "request" | "bundle" | "skipped" | "private-key";

export interface Block {
  kind: BlockKind;
  /** The PEM label, "Base64" or "JSON". */
  label: string;
  /** The whole block in the text, armour included. */
  from: number;
  to: number;
  /** Where its Base64 is, to map a byte back to the character holding it. */
  body?: { from: number; to: number };
  der?: Uint8Array;
  /** Why it is skipped, or why its Base64 could not be read. */
  reason?: string;
  /** For Base64 that could not be read: the character at fault. */
  errorAt?: number;
  /** What in the block is not read: a bundle's signers, a trusted certificate's trust settings. */
  ignored?: string;
  /** A certificate taken from a bundle: which of how many, and where its DER starts in the bundle's. */
  inBundle?: { index: number; count: number; offset: number };
}

const SKIPPED: Record<string, string> = {
  "PUBLIC KEY": "JWT reads public keys",
  "X509 CRL": "CRLs are not read yet",
};
const BUNDLE_LABELS = new Set(["PKCS7", "CMS"]);
const TRUSTED = "TRUSTED CERTIFICATE";
const CERTIFICATE_LABELS = new Set(["CERTIFICATE", "X509 CERTIFICATE"]);
const REQUEST_LABELS = new Set(["CERTIFICATE REQUEST", "NEW CERTIFICATE REQUEST"]);

/** Decodes Base64 in `text` between `from` and `to`, or says where it is not Base64. */
function decodeBody(
  text: string,
  from: number,
  to: number
): { der: Uint8Array } | { errorAt: number } {
  const body = text.slice(from, to);
  const bad = /[^A-Za-z0-9+/=\s]/.exec(body);
  if (bad) return { errorAt: from + bad.index };
  try {
    return { der: fromBase64(body) };
  } catch {
    // Padding in the wrong place, or a length Base64 cannot have: the fault is at the first "=",
    // or else at the end.
    const pad = body.indexOf("=");
    const last = body.trimEnd().length - 1;
    return { errorAt: from + (pad >= 0 ? pad : Math.max(0, last)) };
  }
}

function decodeString(value: string, at: number): { der: Uint8Array } | { errorAt: number } {
  try {
    return { der: fromBase64(value) };
  } catch {
    return { errorAt: at };
  }
}

function blockFromBytes(
  base: Omit<Block, "kind">,
  decoded: { der: Uint8Array } | { errorAt: number },
  kind: BlockKind
): Block {
  if ("errorAt" in decoded)
    return { ...base, kind, reason: "not Base64", errorAt: decoded.errorAt };
  return { ...base, kind, der: decoded.der };
}

const ARMOUR = /-----BEGIN ([^\r\n-][^\r\n]*?)-----/g;

/** `PRIVATE KEY`, `RSA PRIVATE KEY`, `PGP PRIVATE KEY BLOCK`, …: never read, never kept. */
const isPrivateKey = (label: string): boolean => label.includes("PRIVATE KEY");

function pemBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  ARMOUR.lastIndex = 0;
  for (let match = ARMOUR.exec(text); match; match = ARMOUR.exec(text)) {
    const label = match[1]!.trim();
    const from = match.index;
    const bodyFrom = match.index + match[0].length;
    const endLine = `-----END ${label}-----`;
    // The END line is looked for only up to the next BEGIN, so text full of BEGIN lines is read
    // in one pass; it may end in the dashes that next BEGIN starts with.
    const nextBegin = text.indexOf("-----BEGIN ", bodyFrom);
    const searchTo = nextBegin < 0 ? text.length : nextBegin + endLine.length;
    const found = text.slice(bodyFrom, searchTo).indexOf(endLine);
    const endAt = found < 0 ? -1 : bodyFrom + found;
    if (endAt < 0 || (nextBegin >= 0 && nextBegin < endAt)) {
      const to = nextBegin >= 0 ? nextBegin : text.length;
      blocks.push({
        kind: isPrivateKey(label) ? "private-key" : "skipped",
        label,
        from,
        to,
        reason: `no ${endLine} line`,
        ...(isPrivateKey(label) ? {} : { errorAt: from }),
      });
      ARMOUR.lastIndex = to;
      continue;
    }
    const to = endAt + endLine.length;
    ARMOUR.lastIndex = to;
    const base = { label, from, to, body: { from: bodyFrom, to: endAt } };
    if (isPrivateKey(label)) blocks.push({ ...base, kind: "private-key" });
    else if (CERTIFICATE_LABELS.has(label))
      blocks.push(blockFromBytes(base, decodeBody(text, bodyFrom, endAt), "certificate"));
    else if (REQUEST_LABELS.has(label))
      blocks.push(blockFromBytes(base, decodeBody(text, bodyFrom, endAt), "request"));
    else if (BUNDLE_LABELS.has(label))
      blocks.push(blockFromBytes(base, decodeBody(text, bodyFrom, endAt), "bundle"));
    else if (label === TRUSTED)
      blocks.push(
        trustedBlock(blockFromBytes(base, decodeBody(text, bodyFrom, endAt), "certificate"))
      );
    else
      blocks.push({
        ...base,
        kind: "skipped",
        reason: SKIPPED[label] ?? "not a certificate or a request",
      });
  }
  return blocks;
}

/**
 * OpenSSL's `TRUSTED CERTIFICATE`: a certificate, then the trust settings OpenSSL keeps with it,
 * which are ignored.
 */
function trustedBlock(block: Block): Block {
  if (!block.der) return block;
  try {
    const { node, trailing } = parseDer(block.der, []);
    if (!trailing) return block;
    return {
      ...block,
      der: block.der.subarray(0, node.end),
      ignored: "OpenSSL's trust settings",
    };
  } catch {
    // Read as it is, so the certificate's reader says what is wrong.
    return block;
  }
}

/** A DER value's block kind by its structure; PKCS #12 is skipped with a reason. */
function byStructure(der: Uint8Array): { kind: BlockKind; reason?: string } {
  switch (structureOf(der)) {
    case "certificate":
      return { kind: "certificate" };
    case "request":
      return { kind: "request" };
    case "pkcs7":
      return { kind: "bundle" };
    case "pkcs12":
      return { kind: "skipped", reason: "PKCS #12 is password-protected and holds private keys" };
    default:
      return { kind: "skipped", reason: "not a certificate or a request" };
  }
}

/** The strings of an `x5c` chain, an array of them, or a JWK Set's; undefined for other JSON. */
function x5cStrings(value: unknown): string[] | undefined {
  const strings = (list: unknown) =>
    Array.isArray(list) && list.every((item) => typeof item === "string")
      ? (list as string[])
      : undefined;
  if (Array.isArray(value)) return strings(value);
  if (!value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  if (Array.isArray(object.x5c)) return strings(object.x5c);
  if (Array.isArray(object.keys))
    return object.keys.flatMap((key) =>
      key && typeof key === "object" ? (strings((key as Record<string, unknown>).x5c) ?? []) : []
    );
  return undefined;
}

function jsonBlocks(text: string): Block[] | undefined {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  const wanted = x5cStrings(value) ?? [];
  // Each string's place in the text: the string literals in order, matched to the values.
  const literals = [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)];
  const blocks: Block[] = [];
  let next = 0;
  for (const want of wanted) {
    while (next < literals.length && JSON.parse(literals[next]![0]) !== want) next++;
    const literal = literals[next++];
    if (!literal) break;
    const from = literal.index!;
    const to = from + literal[0].length;
    const base = { label: "JSON", from, to, body: { from: from + 1, to: to - 1 } };
    // A string written with escapes ("\/", "\n") is read as the string it stands for; a fault
    // in it is shown at its start.
    const decoded =
      literal[1] === want ? decodeBody(text, from + 1, to - 1) : decodeString(want, from + 1);
    if ("errorAt" in decoded)
      blocks.push({ ...base, kind: "skipped", reason: "not Base64", errorAt: decoded.errorAt });
    else blocks.push({ ...base, ...byStructure(decoded.der), der: decoded.der });
  }
  return blocks;
}

/** Runs of lines holding only Base64 that decode to one complete DER SEQUENCE. */
function bareBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const RUN =
    /(?:^|\n)([ \t]*[A-Za-z0-9+/]+={0,2}[ \t]*(?:\r?\n[ \t]*[A-Za-z0-9+/]+={0,2}[ \t]*)*)(?=\r?\n|$)/g;
  for (const match of text.matchAll(RUN)) {
    const run = match[1]!;
    const from = match.index! + match[0].length - run.length;
    const decoded = decodeBody(text, from, from + run.length);
    if (!("der" in decoded) || decoded.der.length < 2) continue;
    try {
      const { node, trailing } = parseDer(decoded.der, []);
      if (trailing || node.cls !== 0 || node.tag !== TAG.SEQUENCE) continue;
    } catch {
      continue;
    }
    const lead = run.length - run.trimStart().length;
    const end = from + run.trimEnd().length;
    blocks.push({
      label: "Base64",
      from: from + lead,
      to: end,
      body: { from: from + lead, to: end },
      der: decoded.der,
      ...byStructure(decoded.der),
    });
  }
  return blocks;
}

/** Splits the input into blocks, in order. Text outside them is ignored. */
export function splitInput(text: string): Block[] {
  ARMOUR.lastIndex = 0;
  if (ARMOUR.test(text)) return pemBlocks(text);
  return jsonBlocks(text) ?? bareBlocks(text);
}

/**
 * The text offset of the Base64 character holding byte `byte` of a block: its body's
 * non-whitespace characters are counted, four for every three bytes.
 */
export function errorAt(text: string, block: Block, byte: number): number {
  if (!block.body) return block.from;
  const target = Math.floor(byte / 3) * 4 + (byte % 3);
  let seen = 0;
  for (let i = block.body.from; i < block.body.to; i++) {
    if (/\s/.test(text[i]!)) continue;
    if (seen === target) return i;
    seen++;
  }
  return Math.max(block.body.from, block.body.to - 1);
}

/** The 1-based line number of an offset in `text`, from one table of line starts. */
export function lineNumbers(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    // The number of line starts at or before the offset.
    let low = 0,
      high = starts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (starts[mid]! <= offset) low = mid + 1;
      else high = mid;
    }
    return Math.max(1, low);
  };
}

export const pem = (der: Uint8Array, label: string): string =>
  `-----BEGIN ${label}-----\n${toBase64(der).replace(/.{64}(?=.)/g, "$&\n")}\n-----END ${label}-----\n`;

export type Item = Certificate | Request;

/** One block of the input, read: what it holds, or why it could not be read. */
export interface Entry {
  /** 1-based, counting every block, and each certificate in a bundle. */
  number: number;
  block: Block;
  item?: Item;
  /** Why a certificate or request block could not be read. */
  error?: string;
  /** The text offset at fault. */
  errorOffset?: number;
}

export interface ReadInput {
  entries: Entry[];
  /** Certificates and requests past the 200 shown. */
  leftOut: number;
}

export const MAX_ITEMS = 200;

/** Splits and parses the input; at most 200 certificates and requests are read. */
export function readInput(text: string): ReadInput {
  const entries: Entry[] = [];
  const lineOf = lineNumbers(text);
  let shown = 0,
    leftOut = 0;
  let number = 0;
  const blocks = splitInput(text).flatMap((block) => {
    if (block.kind !== "bundle" || !block.der) return [block];
    let bundle;
    try {
      bundle = readBundle(block.der);
    } catch (error) {
      const known = error instanceof DerError;
      return [
        {
          ...block,
          kind: "skipped" as const,
          reason: known ? error.message : "its structure cannot be read",
          ...(known ? { errorAt: errorAt(text, block, error.at) } : {}),
        },
      ];
    }
    const { certificates, ignored } = bundle;
    if (!certificates.length)
      return [
        { ...block, kind: "skipped" as const, reason: "a PKCS #7 bundle with no certificates" },
      ];
    return certificates.map(({ der, offset }, index) => ({
      ...block,
      kind: "certificate" as const,
      der,
      ...(ignored ? { ignored } : {}),
      inBundle: { index, count: certificates.length, offset },
    }));
  });
  blocks.forEach((block) => {
    number++;
    if (block.kind !== "certificate" && block.kind !== "request") {
      entries.push({
        number,
        block,
        ...(block.errorAt !== undefined
          ? { error: notBase64(lineOf, number, block), errorOffset: block.errorAt }
          : {}),
      });
      return;
    }
    if (shown >= MAX_ITEMS) {
      leftOut++;
      return;
    }
    shown++;
    if (!block.der) {
      entries.push({
        number,
        block,
        error: notBase64(lineOf, number, block),
        errorOffset: block.errorAt!,
      });
      return;
    }
    try {
      const item =
        block.kind === "certificate" ? parseCertificate(block.der) : parseRequest(block.der);
      entries.push({ number, block, item });
    } catch (error) {
      // A shape the reader does not expect is this block's error too, never the whole page's.
      const known = error instanceof DerError;
      entries.push({
        number,
        block,
        error: `#${number}: ${known ? error.message : "its structure cannot be read"}`,
        errorOffset: errorAt(text, block, (block.inBundle?.offset ?? 0) + (known ? error.at : 0)),
      });
    }
  });
  return { entries, leftOut };
}

function notBase64(lineOf: (offset: number) => number, number: number, block: Block): string {
  const lines = `lines ${lineOf(block.from)}–${lineOf(block.to)}`;
  return `#${number} (${lines}): ${block.reason ?? "not Base64"}${
    block.reason === "not Base64" && block.errorAt !== undefined
      ? ` at line ${lineOf(block.errorAt)}`
      : ""
  }`;
}

/** Text that holds no private key block: the block and the line break after it removed. */
export function removeBlock(text: string, block: Block): string {
  const after = text.slice(block.to).replace(/^\r?\n/, "");
  return text.slice(0, block.from) + after;
}

/**
 * A file as it goes into the input: UTF-8 text as it is; DER as PEM under the label its structure
 * takes, with the file name in a comment line above it. PKCS #12 is refused.
 */
export function fileToText(bytes: Uint8Array, name: string): { text: string } | { error: string } {
  if (/\.(p12|pfx)$/i.test(name))
    return {
      error: `${name}: PKCS #12 is password-protected and holds private keys. Export the certificate as PEM.`,
    };
  let text: string | undefined;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = undefined;
  }
  if (text !== undefined && !text.includes("\0")) return { text };
  switch (structureOf(bytes)) {
    case "certificate":
      return { text: `# ${name}\n${pem(bytes, "CERTIFICATE")}` };
    case "request":
      return { text: `# ${name}\n${pem(bytes, "CERTIFICATE REQUEST")}` };
    case "pkcs12":
      return {
        error: `${name}: PKCS #12 is password-protected and holds private keys. Export the certificate as PEM.`,
      };
    case "pkcs7":
      return { text: `# ${name}\n${pem(bytes, "PKCS7")}` };
    default:
      return { error: `${name}: not a certificate or a request.` };
  }
}

/** What a Parsed line says of a block. */
export const parsedText = (entry: Entry): string =>
  entry.item ? describeParsed(entry.item) : (entry.error ?? "");
