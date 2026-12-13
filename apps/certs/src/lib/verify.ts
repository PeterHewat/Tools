/**
 * Signatures checked with Web Crypto, over the signed bytes exactly as they arrived. Each
 * signature algorithm maps to what Web Crypto names it; what it cannot express is said, not guessed.
 */

import { webCrypto } from "@tools/bytes";
import { TAG, parseDer, readInteger, valueOf } from "./der.js";
import {
  describeKey,
  readPssParams,
  type AlgorithmId,
  type PssParams,
  type PublicKey,
} from "./key.js";
import { OID, oidName } from "./oids.js";

export type Verdict =
  | { state: "verified" }
  | { state: "failed"; reason?: string }
  | { state: "unsupported"; reason: string };

export interface Signed {
  tbs: Uint8Array;
  signatureAlgorithm: AlgorithmId;
  signature: Uint8Array;
}

type Scheme =
  | { family: "rsa"; hash: string }
  | { family: "pss"; params: PssParams }
  | { family: "ecdsa"; hash: string }
  | { family: "ed25519" }
  | { family: "ed448" };

const WEB_HASH: Record<string, string> = {
  [OID.sha1]: "SHA-1",
  [OID.sha256]: "SHA-256",
  [OID.sha384]: "SHA-384",
  [OID.sha512]: "SHA-512",
};

const RSA: Record<string, string> = {
  [OID.sha1WithRSA]: OID.sha1,
  [OID.sha224WithRSA]: OID.sha224,
  [OID.sha256WithRSA]: OID.sha256,
  [OID.sha384WithRSA]: OID.sha384,
  [OID.sha512WithRSA]: OID.sha512,
  [OID.md5WithRSA]: OID.md5,
};
const ECDSA: Record<string, string> = {
  [OID.ecdsaSha1]: OID.sha1,
  [OID.ecdsaSha224]: OID.sha224,
  [OID.ecdsaSha256]: OID.sha256,
  [OID.ecdsaSha384]: OID.sha384,
  [OID.ecdsaSha512]: OID.sha512,
};

/** The signature's scheme, or why it cannot be checked here. */
function schemeOf(algorithm: AlgorithmId): Scheme | { unsupported: string } {
  const { oid } = algorithm;
  const hashName = (hash: string) => (hash === OID.md5 ? "MD5" : oidName(hash));
  const needHash = (hash: string) =>
    WEB_HASH[hash] ? undefined : { unsupported: `${hashName(hash)} is not supported` };
  if (oid in RSA) return needHash(RSA[oid]!) ?? { family: "rsa", hash: RSA[oid]! };
  if (oid in ECDSA) return needHash(ECDSA[oid]!) ?? { family: "ecdsa", hash: ECDSA[oid]! };
  if (oid === OID.rsassaPss) {
    const params = readPssParams(algorithm.params, []);
    if (params.mgfHash !== params.hash)
      return { unsupported: "Web Crypto needs the MGF1 hash to equal the hash" };
    return needHash(params.hash) ?? { family: "pss", params };
  }
  if (oid === OID.ed25519) return { family: "ed25519" };
  if (oid === OID.ed448) return { family: "ed448" };
  return { unsupported: `${oidName(oid)} is not supported by Web Crypto` };
}

/** DER: a tag, its length and the bytes. */
function encode(tag: number, content: Uint8Array): Uint8Array {
  const length =
    content.length < 0x80
      ? [content.length]
      : content.length < 0x100
        ? [0x81, content.length]
        : [0x82, content.length >> 8, content.length & 0xff];
  return new Uint8Array([tag, ...length, ...content]);
}

const RSA_ENCRYPTION = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

/** An `id-RSASSA-PSS` key as `rsaEncryption` with NULL parameters, the only RSA SPKI Web Crypto imports. */
export function rewrapAsRsa(key: PublicKey): Uint8Array<ArrayBuffer> {
  const bits = encode(0x03, new Uint8Array([0, ...key.key]));
  return new Uint8Array(encode(0x30, new Uint8Array([...RSA_ENCRYPTION, ...bits])));
}

/** May a PSS-restricted key make this signature? Same hashes, and at least its salt length. */
export function pssAllows(key: PssParams, signature: PssParams): boolean {
  return (
    key.hash === signature.hash &&
    key.mgfHash === signature.mgfHash &&
    signature.saltLength >= key.saltLength
  );
}

/** ECDSA's DER SEQUENCE { r, s } as the fixed-length r‖s Web Crypto wants. */
export function ecdsaRaw(signature: Uint8Array, size: number): Uint8Array<ArrayBuffer> | undefined {
  try {
    const { node, trailing } = parseDer(signature, []);
    if (trailing || node.tag !== TAG.SEQUENCE || node.children?.length !== 2) return undefined;
    const raw = new Uint8Array(size * 2);
    for (const [i, part] of node.children.entries()) {
      if (readInteger(part, []).value < 0n) return undefined;
      let bytes = valueOf(part);
      while (bytes.length > size && bytes[0] === 0) bytes = bytes.subarray(1);
      if (bytes.length > size) return undefined;
      raw.set(bytes, i * size + size - bytes.length);
    }
    return raw;
  } catch {
    return undefined;
  }
}

const CURVES: Record<string, number> = { "P-256": 32, "P-384": 48, "P-521": 66 };

const own = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

/** Verifies `signed` with `key`. Never throws: what cannot be checked is "unsupported". */
export async function verifySignature(signed: Signed, key: PublicKey): Promise<Verdict> {
  let subtle: SubtleCrypto;
  try {
    subtle = webCrypto();
  } catch {
    return { state: "unsupported", reason: "Web Crypto needs HTTPS or localhost" };
  }
  let scheme: Scheme | { unsupported: string };
  try {
    scheme = schemeOf(signed.signatureAlgorithm);
  } catch {
    return { state: "unsupported", reason: "The signature's parameters cannot be read" };
  }
  if ("unsupported" in scheme) return { state: "unsupported", reason: scheme.unsupported };
  const described = describeKey(key);
  const keyOid = key.algorithm.oid;
  const mismatch = (wanted: string): Verdict => ({
    state: "failed",
    reason: `the key is ${described.type}, not ${wanted}`,
  });
  let spki: Uint8Array<ArrayBuffer> = own(key.der);
  let importAs: RsaHashedImportParams | EcKeyImportParams | Algorithm;
  let verifyAs: AlgorithmIdentifier | RsaPssParams | EcdsaParams;
  let signature: Uint8Array<ArrayBuffer> = own(signed.signature);
  switch (scheme.family) {
    case "rsa":
    case "pss": {
      if (keyOid !== OID.rsaEncryption && keyOid !== OID.rsassaPss) return mismatch("RSA");
      const hash = WEB_HASH[scheme.family === "rsa" ? scheme.hash : scheme.params.hash]!;
      if (keyOid === OID.rsassaPss) {
        // A PSS key signs only PSS, and within its own parameters when it has them.
        if (scheme.family !== "pss" || (described.pss && !pssAllows(described.pss, scheme.params)))
          return {
            state: "failed",
            reason: "The key's PSS parameters do not allow this signature",
          };
        spki = rewrapAsRsa(key);
      }
      if (scheme.family === "rsa") {
        importAs = { name: "RSASSA-PKCS1-v1_5", hash };
        verifyAs = "RSASSA-PKCS1-v1_5";
      } else {
        importAs = { name: "RSA-PSS", hash };
        verifyAs = { name: "RSA-PSS", saltLength: scheme.params.saltLength };
      }
      break;
    }
    case "ecdsa": {
      if (keyOid !== OID.ecPublicKey) return mismatch("EC");
      const size = CURVES[described.curve ?? ""];
      if (!size)
        return {
          state: "unsupported",
          reason: `${described.curve} is not supported by Web Crypto`,
        };
      const raw = ecdsaRaw(signed.signature, size);
      if (!raw) return { state: "failed", reason: "the ECDSA signature cannot be read" };
      signature = raw;
      importAs = { name: "ECDSA", namedCurve: described.curve! };
      verifyAs = { name: "ECDSA", hash: WEB_HASH[scheme.hash]! };
      break;
    }
    case "ed25519":
    case "ed448": {
      const name = scheme.family === "ed25519" ? "Ed25519" : "Ed448";
      if (keyOid !== (scheme.family === "ed25519" ? OID.ed25519 : OID.ed448)) return mismatch(name);
      importAs = verifyAs = { name };
      break;
    }
  }
  let imported: CryptoKey;
  try {
    imported = await subtle.importKey("spki", spki, importAs, false, ["verify"]);
  } catch {
    return {
      state: "unsupported",
      reason:
        scheme.family === "ed448"
          ? "Ed448 is not supported by this browser"
          : "The key cannot be imported by Web Crypto",
    };
  }
  try {
    return (await subtle.verify(verifyAs, imported, signature, own(signed.tbs)))
      ? { state: "verified" }
      : { state: "failed" };
  } catch {
    return { state: "failed" };
  }
}
