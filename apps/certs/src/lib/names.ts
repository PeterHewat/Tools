/** X.501 Names: read in encoded order, written in strict RFC 4514, compared for chain building. */

import {
  DerError,
  TAG,
  count,
  encodingOf,
  expect,
  hex,
  isStringTag,
  readOid,
  readString,
  type DerNode,
  kids,
} from "./der.js";
import { oidName } from "./oids.js";

export interface NameAttribute {
  oid: string;
  /** Decoded text; undefined when the value is not a string type. */
  text?: string;
  /** The string type, or the DER tag name of anything else. */
  kind: string;
  note?: string;
  /** The value's DER (tag, length and value). */
  der: Uint8Array;
}

export interface Name {
  /** Relative distinguished names in encoded order, each one or more attributes. */
  rdns: NameAttribute[][];
  /** The whole Name's DER. */
  der: Uint8Array;
}

export function parseName(node: DerNode): Name {
  expect(node, TAG.SEQUENCE, "a Name (SEQUENCE)", node.start);
  const rdns = kids(node).map((set) => {
    expect(set, TAG.SET, "a relative distinguished name (SET)", set.start);
    if (!kids(set).length)
      throw new DerError(
        `empty relative distinguished name at byte ${count(set.start)}`,
        set.start
      );
    return kids(set).map((pair) => {
      expect(pair, TAG.SEQUENCE, "an attribute (SEQUENCE)", pair.start);
      const [type, value] = kids(pair);
      if (!type || !value || kids(pair).length !== 2)
        throw new DerError(
          `attribute at byte ${count(pair.start)} is not a type and a value`,
          pair.start
        );
      const oid = readOid(type);
      const der = encodingOf(value);
      if (isStringTag(value)) {
        const read = readString(value);
        return {
          oid,
          text: read.text,
          kind: read.kind,
          ...(read.note ? { note: read.note } : {}),
          der,
        };
      }
      return { oid, kind: value.cls === 0 ? `tag ${value.tag}` : `[${value.tag}]`, der };
    });
  });
  return { rdns, der: encodingOf(node) };
}

/** The attributes RFC 4514 gives a short name; any other is written as its OID. */
const SHORT = new Set(["CN", "L", "ST", "O", "OU", "C", "STREET", "DC", "UID"]);

function escape(value: string): string {
  let out = value.replace(/[\\,+"<>;]/g, (c) => "\\" + c).replace(/\0/g, "\\00");
  if (/^[ #]/.test(out)) out = "\\" + out;
  if (out.endsWith(" ") && out.length > 1 && !out.endsWith("\\ ")) out = out.slice(0, -1) + "\\ ";
  return out;
}

/** Strict RFC 4514: RDNs last first, short names only for the standard's nine, `+` within an RDN. */
export function rfc4514(name: Name): string {
  return [...name.rdns]
    .reverse()
    .map((rdn) =>
      rdn
        .map((attribute) => {
          const short = oidName(attribute.oid);
          if (SHORT.has(short) && attribute.text !== undefined)
            return `${short}=${escape(attribute.text)}`;
          return `${attribute.oid}=#${hex(attribute.der)}`;
        })
        .join("+")
    )
    .join(",");
}

/** A friendly label for an attribute: CN, O, emailAddress, serialNumber, or the dotted OID. */
export const attributeLabel = (oid: string): string => oidName(oid);

/** The most specific common name (the last in encoded order). */
export function commonName(name: Name): string | undefined {
  let found: string | undefined;
  for (const rdn of name.rdns)
    for (const attribute of rdn)
      if (attribute.oid === "2.5.4.3" && attribute.text !== undefined) found = attribute.text;
  return found;
}

/** A short label for a name: its common name, or the whole name when it has none. */
export const nameLabel = (name: Name): string =>
  commonName(name) ?? (rfc4514(name) || "(empty name)");

const fold = (text: string): string => text.trim().replace(/\s+/g, " ").toLowerCase();

/** Equal as DER, or attribute by attribute with string values compared ignoring case and spaces. */
export function namesMatch(a: Name, b: Name): boolean {
  if (hex(a.der) === hex(b.der)) return true;
  if (a.rdns.length !== b.rdns.length) return false;
  return a.rdns.every((rdn, i) => {
    const other = b.rdns[i]!;
    if (rdn.length !== other.length) return false;
    const key = (attribute: NameAttribute) =>
      attribute.oid +
      "=" +
      (attribute.text !== undefined ? fold(attribute.text) : "#" + hex(attribute.der));
    const left = rdn.map(key).sort();
    const right = other.map(key).sort();
    return left.every((value, j) => value === right[j]);
  });
}

export const isEmptyName = (name: Name): boolean => name.rdns.length === 0;
