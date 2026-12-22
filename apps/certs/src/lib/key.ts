/** Algorithm identifiers, public keys and RSA-PSS parameters. */

import { formatCount } from "@tools/ui";
import {
  DerError,
  TAG,
  encodingOf,
  expect,
  parseDer,
  readBitString,
  readInteger,
  readOid,
  smallInteger,
  type DerNode,
  type DerWarning,
  kids,
} from "./der.js";
import { OID, oidName } from "./oids.js";

export interface AlgorithmId {
  oid: string;
  /** The parameters, when present (NULL included). */
  params?: DerNode;
  /** The whole AlgorithmIdentifier's DER, to compare the two signature fields byte for byte. */
  der: Uint8Array;
}

export function readAlgorithm(node: DerNode | undefined, at: number): AlgorithmId {
  const seq = expect(node, TAG.SEQUENCE, "an algorithm identifier (SEQUENCE)", at);
  const [oid, params] = kids(seq);
  if (!oid || kids(seq).length > 2)
    throw new DerError(
      `algorithm identifier at byte ${formatCount(seq.start)} cannot be read`,
      seq.start
    );
  return { oid: readOid(oid), ...(params ? { params } : {}), der: encodingOf(seq) };
}

export interface PssParams {
  hash: string;
  mgfHash: string;
  saltLength: number;
}

const HASHES = new Set<string>([OID.sha1, OID.sha224, OID.sha256, OID.sha384, OID.sha512, OID.md5]);

/**
 * RSASSA-PSS-params (RFC 4055): hash [0], mask generation [1], salt length [2], trailer [3], with
 * SHA-1, MGF1-SHA-1, 20 and 1 when absent. A trailer field other than 1 cannot be read.
 */
export function readPssParams(node: DerNode | undefined, warnings: DerWarning[]): PssParams {
  const params: PssParams = { hash: OID.sha1, mgfHash: OID.sha1, saltLength: 20 };
  if (!node) return params;
  expect(node, TAG.SEQUENCE, "RSASSA-PSS parameters (SEQUENCE)", node.start);
  for (const field of kids(node)) {
    const inner = field.children?.[0];
    if (field.cls !== 2 || !inner)
      throw new DerError(
        `RSASSA-PSS parameter at byte ${formatCount(field.start)} cannot be read`,
        field.start
      );
    if (field.tag === 0) params.hash = readAlgorithm(inner, inner.start).oid;
    else if (field.tag === 1) {
      const mgf = readAlgorithm(inner, inner.start);
      if (mgf.oid !== OID.mgf1 || !mgf.params)
        throw new DerError(
          `mask generation at byte ${formatCount(inner.start)} is not MGF1`,
          inner.start
        );
      params.mgfHash = readAlgorithm(mgf.params, mgf.params.start).oid;
    } else if (field.tag === 2) params.saltLength = smallInteger(inner, warnings);
    else if (field.tag === 3) {
      const trailer = smallInteger(inner, warnings);
      if (trailer !== 1)
        throw new DerError(
          `RSASSA-PSS trailer field at byte ${formatCount(inner.start)} is ${trailer}, not 1`,
          inner.start
        );
    } else
      throw new DerError(
        `RSASSA-PSS parameter at byte ${formatCount(field.start)} cannot be read`,
        field.start
      );
  }
  if (!HASHES.has(params.hash) || !HASHES.has(params.mgfHash))
    throw new DerError(
      `RSASSA-PSS parameters at byte ${formatCount(node.start)} name an unknown hash`,
      node.start
    );
  return params;
}

export interface PublicKey {
  /** The whole SubjectPublicKeyInfo's DER. */
  der: Uint8Array;
  algorithm: AlgorithmId;
  /** The subjectPublicKey BIT STRING's bytes. */
  key: Uint8Array;
}

export function readSpki(node: DerNode | undefined, at: number): PublicKey {
  const seq = expect(node, TAG.SEQUENCE, "a public key (SEQUENCE)", at);
  if (kids(seq).length !== 2)
    throw new DerError(
      `public key at byte ${formatCount(seq.start)} is not an algorithm and a key`,
      seq.start
    );
  const algorithm = readAlgorithm(kids(seq)[0], seq.start);
  return { der: encodingOf(seq), algorithm, key: readBitString(kids(seq)[1]!).bytes };
}

export interface KeyDescription {
  /** "RSA", "EC", "Ed25519", "Ed448", "RSA-PSS", "DSA", or the OID. */
  type: string;
  /** "RSA 2048 bits", "EC P-384", "Ed25519". */
  summary: string;
  fields: { label: string; value: string }[];
  /** The curve's name, for EC keys. */
  curve?: string;
  /** PSS parameters a PSS-restricted key carries; undefined when it has none. */
  pss?: PssParams;
  /** JWT's public-key field reads it. */
  jwt: boolean;
}

const bitLength = (value: bigint): number => (value <= 0n ? 0 : value.toString(2).length);

/** What the key is: algorithm, size, curve or PSS parameters. Never throws: unreadable is said. */
export function describeKey(key: PublicKey): KeyDescription {
  const { oid, params } = key.algorithm;
  const warnings: DerWarning[] = [];
  try {
    if (oid === OID.rsaEncryption || oid === OID.rsassaPss) {
      const rsa = parseDer(key.key, warnings).node;
      expect(rsa, TAG.SEQUENCE, "an RSA public key", 0);
      const [n, e] = kids(rsa);
      const modulus = readInteger(expect(n, TAG.INTEGER, "a modulus", 0), warnings).value;
      const exponent = readInteger(expect(e, TAG.INTEGER, "an exponent", 0), warnings).value;
      const bits = bitLength(modulus);
      const fields = [
        { label: "Size", value: `${formatCount(bits)} bits` },
        { label: "Exponent", value: exponent.toString() },
      ];
      if (oid === OID.rsaEncryption)
        return { type: "RSA", summary: `RSA ${formatCount(bits)} bits`, fields, jwt: true };
      const pss =
        params && !(params.cls === 0 && params.tag === TAG.NULL)
          ? readPssParams(params, warnings)
          : undefined;
      if (pss)
        fields.push(
          { label: "Hash", value: oidName(pss.hash) },
          { label: "MGF1 hash", value: oidName(pss.mgfHash) },
          { label: "Minimum salt length", value: String(pss.saltLength) }
        );
      else fields.push({ label: "Parameters", value: "none: any PSS signature" });
      return {
        type: "RSA-PSS",
        summary: `RSA-PSS ${formatCount(bits)} bits`,
        fields,
        ...(pss ? { pss } : {}),
        jwt: false,
      };
    }
    if (oid === OID.ecPublicKey) {
      const curveOid =
        params && params.cls === 0 && params.tag === TAG.OID ? readOid(params) : undefined;
      const curve = curveOid ? oidName(curveOid) : "explicit parameters";
      return {
        type: "EC",
        summary: `EC ${curve}`,
        fields: [
          {
            label: "Curve",
            value: curveOid && curve !== curveOid ? `${curve} (${curveOid})` : curve,
          },
        ],
        curve,
        jwt: ["P-256", "P-384", "P-521"].includes(curve),
      };
    }
    if (oid === OID.ed25519) return { type: "Ed25519", summary: "Ed25519", fields: [], jwt: true };
    if (oid === OID.ed448) return { type: "Ed448", summary: "Ed448", fields: [], jwt: false };
    if (oid === OID.dsa) {
      return { type: "DSA", summary: "DSA", fields: [], jwt: false };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      type: oidName(oid),
      summary: `${oidName(oid)} (unreadable: ${message})`,
      fields: [],
      jwt: false,
    };
  }
  return {
    type: oidName(oid),
    summary: oidName(oid),
    fields: [{ label: "Algorithm", value: oid }],
    jwt: false,
  };
}
