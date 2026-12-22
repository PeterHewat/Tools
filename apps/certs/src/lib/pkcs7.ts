/**
 * PKCS #7 and CMS bundles (`.p7b`, `.p7c`, PEM `PKCS7` and `CMS`): the certificates they carry.
 * Pure.
 *
 * A bundle is a ContentInfo holding SignedData ([RFC 5652](https://www.rfc-editor.org/rfc/rfc5652)):
 * version, digest algorithms, the content it signs, then `[0]` certificates, `[1]` CRLs and the
 * signer infos. A certificates-only bundle (`openssl crl2pkcs7 -nocrl`, Windows' `.p7b`) has no
 * content and no signers. Anything else a bundle holds is counted, to say it was ignored; nothing
 * in it is verified.
 */
import { formatCount, plural } from "@tools/ui";
import { DerError, encodingOf, expect, kids, parseDer, readOid, TAG } from "./der.js";

const SIGNED_DATA = "1.2.840.113549.1.7.2";

const CONTENT_TYPES: Record<string, string> = {
  "1.2.840.113549.1.7.1": "data",
  "1.2.840.113549.1.7.3": "enveloped data",
  "1.2.840.113549.1.7.5": "digested data",
  "1.2.840.113549.1.7.6": "encrypted data",
  "1.2.840.113549.1.9.16.1.2": "authenticated data",
};

export interface Bundle {
  /** Each certificate's DER and where it starts in the bundle's. */
  certificates: { der: Uint8Array; offset: number }[];
  /** "signed content, 1 signer info": what is in the bundle besides certificates; empty when none. */
  ignored: string;
}

/** The certificates of a SignedData bundle; a DerError, with the byte at fault, for anything else. */
export function readBundle(der: Uint8Array): Bundle {
  const { node } = parseDer(der, []);
  const info = expect(node, TAG.SEQUENCE, "a SEQUENCE", 0);
  const [type, explicit] = kids(info);
  const oid = readOid(expect(type, TAG.OID, "a content type", info.start));
  if (oid !== SIGNED_DATA)
    throw new DerError(
      `a PKCS #7 ${CONTENT_TYPES[oid] ?? oid} holds no certificates to read`,
      type!.start
    );
  const wrapper = expect(explicit, 0, "[0]", type!.end, 2);
  const signed = expect(kids(wrapper)[0], TAG.SEQUENCE, "SignedData", wrapper.start);
  const parts = kids(signed);
  // version, digestAlgorithms, encapContentInfo, then what is optional.
  const encap = expect(parts[2], TAG.SEQUENCE, "the signed content's info", signed.start);
  const ignored: string[] = [];
  if (kids(encap).length > 1) ignored.push("signed content");

  const certificates: Bundle["certificates"] = [];
  let other = 0;
  let crls = 0;
  let signers = 0;
  for (const part of parts.slice(3)) {
    if (part.cls === 2 && part.tag === 0)
      for (const choice of kids(part)) {
        // A certificate is a SEQUENCE; the other choices are tagged (attribute certificates…).
        if (choice.cls === 0 && choice.tag === TAG.SEQUENCE)
          certificates.push({ der: encodingOf(choice), offset: choice.start });
        else other++;
      }
    else if (part.cls === 2 && part.tag === 1) crls += kids(part).length;
    else if (part.cls === 0 && part.tag === TAG.SET) signers += kids(part).length;
    else throw new DerError(`unexpected value at byte ${formatCount(part.start)}`, part.start);
  }
  if (other) ignored.push(plural(other, "other certificate"));
  if (crls) ignored.push(plural(crls, "CRL"));
  if (signers) ignored.push(plural(signers, "signer info"));
  return { certificates, ignored: ignored.join(", ") };
}
