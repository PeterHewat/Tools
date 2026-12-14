/**
 * The checks, one line each, with a state written as a word. No line sums up the others: Trust
 * and Revocation always say Not checked, because a page without a root store or the network
 * cannot know them.
 */

import { digest, toBase64, toHex } from "@tools/bytes";
import { bytesEqual, colonHex } from "./der.js";
import { intermediatesBelow, isSelfSigned, joined, type Chain } from "./chain.js";
import { matchHost, reduceHost } from "./hostname.js";
import type { Entry, Item } from "./input.js";
import { nameLabel, namesMatch } from "./names.js";
import { OID, oidName } from "./oids.js";
import { days, formatInstant, type Zone } from "./time.js";
import type { Verdict } from "./verify.js";
import { describeParsed, type Certificate } from "./x509.js";

export type CheckState = "pass" | "warning" | "fail" | "not-checked";

export interface Check {
  name: string;
  state: CheckState;
  text: string;
  /** Addresses to copy (Revocation). */
  addresses?: string[];
}

export interface Fingerprints {
  sha256: Uint8Array;
  sha1: Uint8Array;
  /** SHA-256 of the SubjectPublicKeyInfo, the form `pin-sha256` uses. */
  spki: Uint8Array;
}

export async function fingerprintsOf(item: Item): Promise<Fingerprints> {
  const own = (bytes: Uint8Array) => new Uint8Array(bytes);
  const [sha256, sha1, spki] = await Promise.all([
    digest(own(item.der), "SHA-256"),
    digest(own(item.der), "SHA-1"),
    digest(own(item.publicKey.der), "SHA-256"),
  ]);
  return { sha256, sha1, spki };
}

export type FingerprintStyle = "colons" | "hex" | "base64";

/** `AB:CD:…` upper case, plain lower-case hex, or Base64. */
export function formatFingerprint(bytes: Uint8Array, style: FingerprintStyle): string {
  return style === "colons" ? colonHex(bytes) : style === "hex" ? toHex(bytes) : toBase64(bytes);
}

/**
 * An expected fingerprint against every certificate and request here. Spaces and colons are
 * removed, then its length says what it is: 64 or 40 characters are hex, compared ignoring case;
 * 44 (ending in `=`), 43, 28 or 27 are Base64 or Base64url, compared without padding and with
 * either alphabet's two last characters taken as the same.
 */
export function matchFingerprint(
  typed: string,
  all: { number: number; fingerprints: Fingerprints }[]
): Check {
  const name = "Expected fingerprint";
  const text = typed.replace(/[\s:]/g, "");
  const hexLength = text.length === 64 || text.length === 40;
  const base64Length =
    (text.length === 44 && text.endsWith("=")) ||
    text.length === 43 ||
    text.length === 28 ||
    text.length === 27;
  const isHex = hexLength && /^[\da-f]+$/i.test(text);
  const isBase64 = base64Length && /^[A-Za-z0-9+/_-]+={0,2}$/.test(text);
  if (!isHex && !isBase64)
    return { name, state: "fail", text: "Not a SHA-256 or SHA-1 fingerprint" };
  const base64 = (value: string) => value.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  const form = (bytes: Uint8Array) => (isHex ? toHex(bytes) : base64(toBase64(bytes)));
  const wanted = isHex ? text.toLowerCase() : base64(text);
  const kinds = [
    ["sha256", "the SHA-256 fingerprint"],
    ["sha1", "the SHA-1 fingerprint"],
    ["spki", "the SPKI SHA-256"],
  ] as const;
  for (const [kind, label] of kinds) {
    const numbers = all
      .filter((entry) => form(entry.fingerprints[kind]) === wanted)
      .map((e) => e.number);
    if (numbers.length)
      return { name, state: "pass", text: `Matches ${label} of ${joined(numbers)}` };
  }
  return { name, state: "fail", text: "Matches no certificate here" };
}

export interface CheckContext {
  /** The instant checked at: now, or Check at. */
  at: number;
  /** Said on the Validity period line (a Check at in a clock change). */
  atNote?: string;
  zone: Zone;
  hostname: string;
  expected: string;
  /** Web Crypto is there: signatures and fingerprints can be checked. */
  crypto: boolean;
  chain: Chain;
  /** The certificates by number. */
  certs: Map<number, Certificate>;
  /** Every certificate's and request's fingerprints, when computed. */
  fingerprints?: { number: number; fingerprints: Fingerprints }[];
  /** A request's own signature, verified with its own key. */
  requestVerdict?: Verdict;
}

/** The extension with this OID when it is there but its value could not be read. */
const unreadable = (item: Item, oid: string) =>
  item.decoded.find((ext) => ext.oid === oid && ext.error !== undefined);

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const NO_CRYPTO = "Web Crypto needs HTTPS or localhost";

function encoding(item: Item): Check[] {
  if (!item.warnings.length) return [{ name: "Encoding", state: "pass", text: "Strict DER" }];
  return item.warnings.map((warning) => ({
    name: "Encoding",
    state: "warning",
    text: sentence(warning.message),
  }));
}

function validity(cert: Certificate, ctx: CheckContext): Check {
  const name = "Validity period";
  const note = ctx.atNote ? `. ${ctx.atNote}` : "";
  const { notBefore, notAfter } = cert;
  if (ctx.at < notBefore.ms)
    return {
      name,
      state: "fail",
      text: `Not valid until ${formatInstant(notBefore.ms, ctx.zone)} (in ${days(notBefore.ms - ctx.at)})${note}`,
    };
  if (notAfter.noExpiry)
    return { name, state: "pass", text: `No defined expiration (RFC 5280 §4.1.2.5)${note}` };
  if (ctx.at > notAfter.ms)
    return {
      name,
      state: "fail",
      text: `Expired ${formatInstant(notAfter.ms, ctx.zone)} (${days(ctx.at - notAfter.ms)} ago)${note}`,
    };
  const left = notAfter.ms - ctx.at;
  return {
    name,
    state: left <= 30 * 86_400_000 ? "warning" : "pass",
    text: `Valid until ${formatInstant(notAfter.ms, ctx.zone)} (${days(left)})${note}`,
  };
}

function hostname(cert: Certificate, ctx: CheckContext): Check[] {
  if (!ctx.hostname.trim()) return [];
  const name = "Hostname";
  if (cert.info.basicConstraints?.ca)
    return [{ name, state: "not-checked", text: "A CA certificate is not a server's" }];
  const host = reduceHost(ctx.hostname);
  if (host.kind === "invalid") return [{ name, state: "not-checked", text: host.reason }];
  if (unreadable(cert, OID.subjectAltName))
    return [{ name, state: "fail", text: "The subject alternative names cannot be read" }];
  const result = matchHost(host, cert.info.names);
  return [{ name, state: result.pass ? "pass" : "fail", text: result.text }];
}

function signatureAlgorithm(cert: Certificate): Check {
  const name = "Signature algorithm";
  if (!bytesEqual(cert.innerAlgorithm.der, cert.signatureAlgorithm.der))
    return {
      name,
      state: "fail",
      text: "The algorithm outside the signed part differs from the one inside it",
    };
  return {
    name,
    state: "pass",
    text: `${oidName(cert.signatureAlgorithm.oid)}, the same inside and outside the signed part`,
  };
}

const SHA1 = new Set<string>([OID.sha1WithRSA, OID.ecdsaSha1]);

function signature(number: number, cert: Certificate, ctx: CheckContext): Check {
  const name = "Signature";
  if (!ctx.crypto) return { name, state: "not-checked", text: NO_CRYPTO };
  const links = ctx.chain.links.get(number);
  if (!links) return { name, state: "not-checked", text: "Issuer not supplied" };
  const label = (n: number) => {
    const issuer = ctx.certs.get(n);
    return issuer ? `#${n} (${nameLabel(issuer.subject)})` : `#${n}`;
  };
  if (links.issuers.length) {
    const signed =
      links.issuers.length === 1
        ? `Signed by ${label(links.issuers[0]!)}`
        : `Signed by ${joined(links.issuers)}`;
    if (SHA1.has(cert.signatureAlgorithm.oid))
      return {
        name,
        state: "warning",
        text: `${signed}. SHA-1 signature: browsers no longer accept it`,
      };
    // Found by its key alone. Anything checking a chain looks the issuer up by name.
    const named = links.issuers.some((n) =>
      namesMatch(cert.issuer, ctx.certs.get(n)?.subject ?? cert.issuer)
    );
    if (!named)
      return {
        name,
        state: "warning",
        text: `${signed}, but it names its issuer as ${nameLabel(cert.issuer)}: browsers will not link the two`,
      };
    return { name, state: "pass", text: signed };
  }
  if (isSelfSigned(links))
    return { name, state: "pass", text: "Self-signed: signature verified with its own key" };
  const failed = links.candidates.filter((c) => c.verdict.state === "failed");
  if (failed.length) {
    const reasons = failed
      .map((c) =>
        c.verdict.state === "failed" && c.verdict.reason ? ` (${c.verdict.reason})` : ""
      )
      .find(Boolean);
    return {
      name,
      state: "fail",
      text: `The signature does not match ${failed.map((c) => `#${c.issuer}'s`).join(" or ")} key${reasons ?? ""}`,
    };
  }
  const unsupported = [links.self, ...links.candidates.map((c) => c.verdict)].find(
    (verdict) => verdict?.state === "unsupported"
  );
  if (unsupported?.state === "unsupported")
    return { name, state: "not-checked", text: unsupported.reason };
  if (links.selfIssued)
    return {
      name,
      state: "not-checked",
      text: "Self-issued; not signed by its own key, and its issuer is not supplied",
    };
  return { name, state: "not-checked", text: "Issuer not supplied" };
}

function issuerMaySign(number: number, ctx: CheckContext): Check[] {
  const links = ctx.chain.links.get(number);
  if (!links) return [];
  const name = "Issuer may sign certificates";
  return [...new Set([...links.issuers, ...links.byName])]
    .filter((n) => n !== number)
    .map((n): Check => {
      const issuer = ctx.certs.get(n)!;
      const who = `#${n}`;
      if (issuer.version === 1)
        return {
          name,
          state: "warning",
          text: `${who} is a v1 certificate: whether it is a CA cannot be stated`,
        };
      const constraints = issuer.info.basicConstraints;
      const badConstraints = unreadable(issuer, OID.basicConstraints);
      if (badConstraints)
        return {
          name,
          state: badConstraints.critical ? "fail" : "warning",
          text: `${who}'s basic constraints cannot be read: whether it is a CA cannot be stated`,
        };
      if (!constraints)
        return {
          name,
          state: "warning",
          text: `${who} has no basic constraints: not a CA by RFC 5280`,
        };
      if (!constraints.ca)
        return {
          name,
          state: "fail",
          text: `${who} is not a CA: its basic constraints say CA:FALSE`,
        };
      const badUsage = unreadable(issuer, OID.keyUsage);
      if (badUsage)
        return {
          name,
          state: badUsage.critical ? "fail" : "warning",
          text: `${who}'s key usage cannot be read: whether it may sign certificates cannot be stated`,
        };
      if (issuer.info.keyUsage && !issuer.info.keyUsage.includes("keyCertSign"))
        return {
          name,
          state: "fail",
          text: `${who}'s key usage does not include certificate signing`,
        };
      if (constraints.pathLen !== undefined) {
        const below = intermediatesBelow(ctx.chain.links, number);
        if (below > constraints.pathLen)
          return {
            name,
            state: "fail",
            text: `${who}'s path length ${constraints.pathLen} allows ${constraints.pathLen === 0 ? "no intermediates" : `at most ${constraints.pathLen}`} below it; ${below} here`,
          };
        return {
          name,
          state: "pass",
          text: `${who} is a CA, and its path length ${constraints.pathLen} allows the ${below} below it`,
        };
      }
      return { name, state: "pass", text: `${who} is a CA that may sign certificates` };
    });
}

function criticalExtensions(item: Item): Check {
  const name = "Critical extensions";
  const critical = item.decoded.filter((ext) => ext.critical);
  const listed = (exts: typeof critical) => exts.map((ext) => ext.name).join(", ");
  const unknown = critical.filter((ext) => !ext.known);
  const unread = critical.filter((ext) => ext.known && ext.error !== undefined);
  if (unknown.length && !unread.length)
    return {
      name,
      state: "fail",
      text: `Not recognised: ${listed(unknown)}. Software that does not know a critical extension must reject the ${item.kind}`,
    };
  // RFC 5280 §4.2: a critical extension that cannot be processed rejects the certificate too.
  if (unread.length)
    return {
      name,
      state: "fail",
      text: `${unknown.length ? `Not recognised: ${listed(unknown)}; cannot` : "Cannot"} be read: ${listed(unread)}. Software that cannot process a critical extension must reject the ${item.kind}`,
    };
  return {
    name,
    state: "pass",
    text: critical.length
      ? "Every critical extension is one Certs recognises and reads"
      : "No critical extensions",
  };
}

function expectedFingerprint(ctx: CheckContext): Check[] {
  if (!ctx.expected.trim()) return [];
  if (!ctx.fingerprints)
    return [{ name: "Expected fingerprint", state: "not-checked", text: NO_CRYPTO }];
  return [matchFingerprint(ctx.expected, ctx.fingerprints)];
}

/** Every check for one entry, in the order they are shown. */
export function checksFor(entry: Entry, ctx: CheckContext): Check[] {
  if (!entry.item) return [{ name: "Parsed", state: "fail", text: entry.error ?? "Not read" }];
  const item = entry.item;
  const parsed: Check = { name: "Parsed", state: "pass", text: describeParsed(item) };
  if (item.kind === "request") {
    const verdict = ctx.requestVerdict;
    const sig: Check = !ctx.crypto
      ? { name: "Signature", state: "not-checked", text: NO_CRYPTO }
      : verdict?.state === "verified"
        ? {
            name: "Signature",
            state: "pass",
            text: "The requester holds the private key. The request's names are not verified by anyone.",
          }
        : verdict?.state === "unsupported"
          ? { name: "Signature", state: "not-checked", text: verdict.reason }
          : verdict?.state === "failed"
            ? {
                name: "Signature",
                state: "fail",
                text: "The signature does not match the request's own key",
              }
            : { name: "Signature", state: "not-checked", text: "Checking…" };
    return [parsed, ...encoding(item), sig, criticalExtensions(item), ...expectedFingerprint(ctx)];
  }
  const cert = item;
  const revocation = [...cert.info.ocsp, ...cert.info.crl];
  return [
    parsed,
    ...encoding(cert),
    validity(cert, ctx),
    ...hostname(cert, ctx),
    signatureAlgorithm(cert),
    signature(entry.number, cert, ctx),
    ...issuerMaySign(entry.number, ctx),
    criticalExtensions(cert),
    ...expectedFingerprint(ctx),
    {
      name: "Trust",
      state: "not-checked",
      text: "Certs has no root store. A root in the input is not trusted because it is there.",
    },
    {
      name: "Revocation",
      state: "not-checked",
      text: revocation.length
        ? "Needs the network"
        : "Needs the network; the certificate names no OCSP or CRL address",
      ...(revocation.length ? { addresses: revocation } : {}),
    },
  ];
}
