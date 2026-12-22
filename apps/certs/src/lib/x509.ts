/** X.509 certificates (RFC 5280) and PKCS #10 requests (RFC 2986), from DER to a plain model. */

import { formatCount, plural } from "@tools/ui";
import {
  DerError,
  TAG,
  encodingOf,
  expect,
  parseDer,
  readBitString,
  readInteger,
  readOid,
  readTime,
  smallInteger,
  type DerInteger,
  type DerNode,
  type DerTime,
  type DerWarning,
  kids,
} from "./der.js";
import {
  decodeExtensions,
  readExtensionList,
  type CertInfo,
  type DecodedExtension,
  type Extension,
} from "./extensions.js";
import { readAlgorithm, readPssParams, readSpki, type AlgorithmId, type PublicKey } from "./key.js";
import { parseName, type Name } from "./names.js";
import { OID, oidName } from "./oids.js";

interface Signed {
  /** The structure's own bytes (bytes after it excluded). */
  der: Uint8Array;
  /** The signed part, exactly as it arrived. */
  tbs: Uint8Array;
  signatureAlgorithm: AlgorithmId;
  signature: Uint8Array;
  subject: Name;
  publicKey: PublicKey;
  extensions: Extension[];
  decoded: DecodedExtension[];
  info: CertInfo;
  /** Departures from DER whose meaning is clear. */
  warnings: DerWarning[];
}

export interface Certificate extends Signed {
  kind: "certificate";
  /** 1, 2 or 3. */
  version: number;
  serial: DerInteger;
  /** tbsCertificate.signature, which must equal the outer signatureAlgorithm. */
  innerAlgorithm: AlgorithmId;
  issuer: Name;
  notBefore: DerTime;
  notAfter: DerTime;
}

export interface RequestAttribute {
  oid: string;
  values: DerNode[];
}

export interface Request extends Signed {
  kind: "request";
  version: number;
  attributes: RequestAttribute[];
}

/** What the signed bytes say they are, for the Parsed line. */
export const describeParsed = (item: Certificate | Request): string =>
  item.kind === "certificate" ? `X.509 v${item.version} certificate` : "PKCS #10 request";

function outer(der: Uint8Array, what: string, warnings: DerWarning[]) {
  const { node, trailing } = parseDer(der, warnings);
  if (node.cls !== 0 || node.tag !== TAG.SEQUENCE || kids(node).length !== 3)
    throw new DerError(`not a ${what}: expected a SEQUENCE of three at byte 0`, 0);
  if (trailing)
    warnings.push({
      at: node.end,
      message: `${plural(trailing, "byte")} after the ${what}'s own; fingerprints cover only the ${what}'s bytes`,
    });
  const [tbs, algorithm, signature] = kids(node) as [DerNode, DerNode, DerNode];
  expect(tbs, TAG.SEQUENCE, `the signed part of the ${what} (SEQUENCE)`, tbs.start);
  const sig = readBitString(signature);
  if (sig.unused)
    throw new DerError(
      `signature at byte ${formatCount(signature.start)} is not a whole number of bytes`,
      signature.start
    );
  const signatureAlgorithm = readAlgorithm(algorithm, algorithm.start);
  // RSASSA-PSS parameters that cannot be read (a trailer field other than 1) fail Parsed.
  if (signatureAlgorithm.oid === OID.rsassaPss) readPssParams(signatureAlgorithm.params, warnings);
  return {
    der: encodingOf(node),
    tbs,
    signatureAlgorithm,
    signature: sig.bytes,
  };
}

/** Reads a certificate. Throws `DerError` where reading fails, with the byte it failed at. */
export function parseCertificate(der: Uint8Array): Certificate {
  const warnings: DerWarning[] = [];
  const top = outer(der, "certificate", warnings);
  const fields = kids(top.tbs);
  let i = 0;
  let version = 1;
  const first = fields[0];
  if (first && first.cls === 2 && first.tag === 0) {
    const value = first.children?.[0];
    if (!value)
      throw new DerError(`version at byte ${formatCount(first.start)} cannot be read`, first.start);
    version = smallInteger(value, warnings) + 1;
    if (version < 1 || version > 3)
      throw new DerError(
        `version at byte ${formatCount(first.start)} is ${version - 1}, not 0, 1 or 2`,
        first.start
      );
    if (version === 1)
      warnings.push({ at: first.start, message: "version v1 encoded, though it is the default" });
    i++;
  }
  const at = (index: number) => fields[index]?.start ?? top.tbs.end;
  const serialNode = expect(fields[i], TAG.INTEGER, "a serial number (INTEGER)", at(i));
  const serial = readInteger(serialNode, warnings);
  if (serial.value < 0n)
    warnings.push({ at: serialNode.start, message: "the serial number is negative" });
  if (serial.length > 20)
    warnings.push({
      at: serialNode.start,
      message: `the serial number is ${serial.length} octets, more than 20`,
    });
  i++;
  const innerAlgorithm = readAlgorithm(fields[i], at(i));
  i++;
  const issuer = parseName(expect(fields[i], TAG.SEQUENCE, "an issuer name (SEQUENCE)", at(i)));
  i++;
  const validity = expect(fields[i], TAG.SEQUENCE, "a validity period (SEQUENCE)", at(i));
  if (kids(validity).length !== 2)
    throw new DerError(
      `validity at byte ${formatCount(validity.start)} is not two times`,
      validity.start
    );
  const notBefore = readTime(kids(validity)[0]!, warnings);
  const notAfter = readTime(kids(validity)[1]!, warnings);
  i++;
  const subject = parseName(expect(fields[i], TAG.SEQUENCE, "a subject name (SEQUENCE)", at(i)));
  i++;
  const publicKey = readSpki(fields[i], at(i));
  i++;
  let extensions: Extension[] = [];
  for (; i < fields.length; i++) {
    const field = fields[i]!;
    if (field.cls !== 2 || field.tag > 3)
      throw new DerError(
        `unexpected ${field.cls === 0 ? "field" : "tag"} at byte ${formatCount(field.start)}`,
        field.start
      );
    if (field.tag === 3) {
      const list = field.children?.[0];
      if (!list)
        throw new DerError(
          `extensions at byte ${formatCount(field.start)} cannot be read`,
          field.start
        );
      extensions = readExtensionList(list, warnings);
    }
  }
  if (extensions.length && version < 3)
    warnings.push({
      at: top.tbs.start,
      message: `a version ${version} certificate with extensions`,
    });
  const { decoded, info } = decodeExtensions(extensions, warnings);
  return {
    kind: "certificate",
    der: top.der,
    tbs: encodingOf(top.tbs),
    signatureAlgorithm: top.signatureAlgorithm,
    signature: top.signature,
    version,
    serial,
    innerAlgorithm,
    issuer,
    notBefore,
    notAfter,
    subject,
    publicKey,
    extensions,
    decoded,
    info,
    warnings,
  };
}

/** Reads a PKCS #10 certification request. */
export function parseRequest(der: Uint8Array): Request {
  const warnings: DerWarning[] = [];
  const top = outer(der, "request", warnings);
  const fields = kids(top.tbs);
  if (fields.length !== 4)
    throw new DerError(
      `not a request: expected four fields at byte ${formatCount(top.tbs.start)}`,
      top.tbs.start
    );
  const version = smallInteger(fields[0]!, warnings) + 1;
  if (version !== 1)
    throw new DerError(
      `version at byte ${formatCount(fields[0]!.start)} is ${version - 1}, not 0`,
      fields[0]!.start
    );
  const subject = parseName(
    expect(fields[1], TAG.SEQUENCE, "a subject name (SEQUENCE)", fields[1]!.start)
  );
  const publicKey = readSpki(fields[2], fields[2]!.start);
  const set = fields[3]!;
  if (set.cls !== 2 || set.tag !== 0 || !set.constructed)
    throw new DerError(`expected attributes [0] at byte ${formatCount(set.start)}`, set.start);
  let extensions: Extension[] = [];
  const attributes = kids(set).map((attribute): RequestAttribute => {
    expect(attribute, TAG.SEQUENCE, "an attribute (SEQUENCE)", attribute.start);
    const oid = readOid(kids(attribute)[0]!);
    const values = kids(
      expect(kids(attribute)[1], TAG.SET, "attribute values (SET)", attribute.start)
    );
    if (oid === OID.extensionRequest && values[0])
      extensions = readExtensionList(values[0], warnings);
    return { oid, values };
  });
  const { decoded, info } = decodeExtensions(extensions, warnings);
  return {
    kind: "request",
    der: top.der,
    tbs: encodingOf(top.tbs),
    signatureAlgorithm: top.signatureAlgorithm,
    signature: top.signature,
    version,
    subject,
    publicKey,
    attributes,
    extensions,
    decoded,
    info,
    warnings,
  };
}

/** The structure a DER value takes: a certificate, a request, PKCS #7, PKCS #12, or none known. */
export type Structure = "certificate" | "request" | "pkcs7" | "pkcs12" | "unknown";

export function structureOf(der: Uint8Array): Structure {
  try {
    return sniff(der);
  } catch {
    return "unknown";
  }
}

function sniff(der: Uint8Array): Structure {
  let node: DerNode;
  try {
    node = parseDer(der, []).node;
  } catch {
    return "unknown";
  }
  if (node.cls !== 0 || node.tag !== TAG.SEQUENCE) return "unknown";
  const [a, b, c] = kids(node);
  // PFX: INTEGER 3, then a ContentInfo.
  if (a?.cls === 0 && a.tag === TAG.INTEGER && b?.cls === 0 && b.tag === TAG.SEQUENCE) {
    try {
      if (
        readInteger(a, []).value === 3n &&
        b.children?.[0] &&
        readOid(b.children[0]).startsWith("1.2.840.113549.1.7.")
      )
        return "pkcs12";
    } catch {
      /* not PKCS #12 */
    }
  }
  // ContentInfo: an OID then [0].
  if (a?.cls === 0 && a.tag === TAG.OID && b?.cls === 2 && b.tag === 0) {
    try {
      if (readOid(a).startsWith("1.2.840.113549.1.7.")) return "pkcs7";
    } catch {
      return "unknown";
    }
  }
  if (kids(node).length !== 3 || !a || a.cls !== 0 || a.tag !== TAG.SEQUENCE) return "unknown";
  if (b?.cls !== 0 || b.tag !== TAG.SEQUENCE || c?.cls !== 0 || c.tag !== TAG.BIT_STRING)
    return "unknown";
  // A request's signed part is INTEGER, Name, SPKI, [0]; a certificate's has its validity.
  const tbs = kids(a);
  const last = tbs[tbs.length - 1];
  if (
    tbs.length === 4 &&
    tbs[0]?.cls === 0 &&
    tbs[0].tag === TAG.INTEGER &&
    last?.cls === 2 &&
    last.tag === 0
  )
    return "request";
  return "certificate";
}

/** The algorithm's name, with its OID. */
export const algorithmLabel = (algorithm: AlgorithmId): string => {
  const name = oidName(algorithm.oid);
  return name === algorithm.oid ? name : `${name} (${algorithm.oid})`;
};
