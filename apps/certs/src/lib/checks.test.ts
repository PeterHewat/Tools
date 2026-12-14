/** Fixtures: see x509.test.ts and verify.test.ts for the OpenSSL commands that made them. */
import { describe, expect, test } from "bun:test";
import { toBase64, toHex } from "@tools/bytes";
import { buildChain, type CertLinks } from "./chain.js";
import {
  checksFor,
  fingerprintsOf,
  matchFingerprint,
  type Check,
  type CheckContext,
} from "./checks.js";
import { decodeExtensions } from "./extensions.js";
import { readInput } from "./input.js";
import { OID } from "./oids.js";
import { fixtureText } from "./test-fixtures.js";
import { resolveCheckAt } from "./time.js";
import { verifySignature } from "./verify.js";
import type { Certificate } from "./x509.js";

const NOW = Date.UTC(2026, 11, 9, 12);

/** Reads the text, links it and runs every check for block `number`. */
async function checks(
  text: string,
  number: number,
  extra: Partial<CheckContext> = {}
): Promise<Check[]> {
  const { entries } = readInput(text);
  const certs = new Map<number, Certificate>();
  for (const entry of entries)
    if (entry.item?.kind === "certificate") certs.set(entry.number, entry.item);
  const chain = await buildChain(
    [...certs].map(([n, cert]) => ({ number: n, cert })),
    (subject, issuer) => verifySignature(subject, issuer.publicKey)
  );
  const fingerprints = await Promise.all(
    entries
      .filter((e) => e.item)
      .map(async (e) => ({ number: e.number, fingerprints: await fingerprintsOf(e.item!) }))
  );
  const entry = entries.find((e) => e.number === number)!;
  const requestVerdict =
    entry.item?.kind === "request"
      ? await verifySignature(entry.item, entry.item.publicKey)
      : undefined;
  return checksFor(entry, {
    at: NOW,
    zone: "utc",
    hostname: "",
    expected: "",
    crypto: true,
    chain,
    certs,
    fingerprints,
    ...(requestVerdict ? { requestVerdict } : {}),
    ...extra,
  });
}
const line = (all: Check[], name: string) => all.find((check) => check.name === name);
const chain = fixtureText("example-chain");

describe("checks for the example chain", () => {
  test("the leaf: every check on its own line", async () => {
    const all = await checks(chain, 1, { hostname: "www.example.test" });
    expect(all.map((check) => [check.name, check.state])).toEqual([
      ["Parsed", "pass"],
      ["Encoding", "pass"],
      ["Validity period", "pass"],
      ["Hostname", "fail"],
      ["Signature algorithm", "pass"],
      ["Signature", "pass"],
      ["Issuer may sign certificates", "pass"],
      ["Critical extensions", "pass"],
      ["Trust", "not-checked"],
      ["Revocation", "not-checked"],
    ]);
    expect(line(all, "Parsed")!.text).toBe("X.509 v3 certificate");
    expect(line(all, "Validity period")!.text).toBe(
      "Valid until 2049-12-31 23:59:59 UTC (8,423 days)"
    );
    expect(line(all, "Hostname")!.text).toBe(
      "www.example.test is not among the DNS names (example.test)"
    );
    expect(line(all, "Signature")!.text).toBe("Signed by #2 (Example Intermediate CA)");
    expect(line(all, "Issuer may sign certificates")!.text).toBe(
      "#2 is a CA, and its path length 0 allows the 0 below it"
    );
    expect(line(all, "Revocation")!.addresses).toEqual([
      "http://ocsp.example.test",
      "http://crl.example.test/inter.crl",
    ]);
  });
  test("the hostname matches the leaf, and is not checked on a CA", async () => {
    expect(
      line(await checks(chain, 1, { hostname: "https://Example.test/" }), "Hostname")!.state
    ).toBe("pass");
    expect(line(await checks(chain, 2, { hostname: "example.test" }), "Hostname")!).toEqual({
      name: "Hostname",
      state: "not-checked",
      text: "A CA certificate is not a server's",
    });
  });
  test("the root is self-signed; its issuer checks do not run", async () => {
    const all = await checks(chain, 3);
    expect(line(all, "Signature")!.text).toBe("Self-signed: signature verified with its own key");
    expect(line(all, "Issuer may sign certificates")).toBeUndefined();
  });
  test("validity at another instant, expiring soon, expired and not yet valid", async () => {
    const soon = Date.UTC(2049, 11, 20);
    expect(line(await checks(chain, 1, { at: soon }), "Validity period")!.state).toBe("warning");
    expect(
      line(await checks(chain, 1, { at: Date.UTC(2050, 0, 8) }), "Validity period")!.text
    ).toBe("Expired 2049-12-31 23:59:59 UTC (7 days ago)");
    expect(
      line(await checks(chain, 1, { at: Date.UTC(2024, 0, 1) }), "Validity period")!.text
    ).toBe("Not valid until 2025-01-01 00:00:00 UTC (in 366 days)");
  });
  test("a SHA-1 signature from another certificate is a warning", async () => {
    const sha1 = fixtureText("sha1");
    const all = await checks(`${sha1}\n${chain}`, 1);
    expect(line(all, "Signature")!).toEqual({
      name: "Signature",
      state: "warning",
      text: "Signed by #4 (Example Root CA). SHA-1 signature: browsers no longer accept it",
    });
  });
});

describe("unusual certificates", () => {
  test("an unknown critical extension fails", async () => {
    const check = line(await checks(fixtureText("unknown-critical"), 1), "Critical extensions")!;
    expect(check.state).toBe("fail");
    expect(check.text).toContain("Not recognised: 1.3.6.1.4.1.55555.1");
  });
  test("encoding warnings each get a line", async () => {
    const all = await checks(fixtureText("negative-serial"), 1);
    expect(all.filter((check) => check.name === "Encoding")).toEqual([
      { name: "Encoding", state: "warning", text: "The serial number is negative" },
    ]);
  });
  test("MD5 is not checked; an issuer not supplied is not checked", async () => {
    expect(line(await checks(fixtureText("md5"), 1), "Signature")!).toEqual({
      name: "Signature",
      state: "not-checked",
      text: "MD5 is not supported",
    });
    expect(
      line(
        await checks(chain.split("-----END CERTIFICATE-----")[0] + "-----END CERTIFICATE-----", 1),
        "Signature"
      )!.text
    ).toBe("Issuer not supplied");
  });
  test("self-issued alone: not checked, not failed", async () => {
    expect(line(await checks(fixtureText("self-issued"), 1), "Signature")!).toEqual({
      name: "Signature",
      state: "not-checked",
      text: "Self-issued; not signed by its own key, and its issuer is not supplied",
    });
  });
  test("issuers that may not sign: CA:FALSE, v1, and a path length exceeded", async () => {
    // Links made by hand: which certificate signed which is what these checks read.
    const text = `${chain}\n${fixtureText("v1")}`;
    const { entries } = readInput(text);
    const certs = new Map(entries.map((e) => [e.number, e.item as Certificate]));
    const link = (number: number, issuers: number[]): CertLinks => ({
      number,
      candidates: [],
      selfIssued: false,
      issuers,
      byName: [],
    });
    const ctx = (links: CertLinks[]): CheckContext => ({
      at: NOW,
      zone: "utc",
      hostname: "",
      expected: "",
      crypto: true,
      chain: { links: new Map(links.map((l) => [l.number, l])), groups: [] },
      certs,
    });
    const issuerLine = (number: number, links: CertLinks[]) =>
      line(checksFor(entries[number - 1]!, ctx(links)), "Issuer may sign certificates")!;
    // #2 (the intermediate) as if signed by #1, the leaf.
    expect(issuerLine(2, [link(1, []), link(2, [1])]).text).toBe(
      "#1 is not a CA: its basic constraints say CA:FALSE"
    );
    expect(issuerLine(2, [link(4, []), link(2, [4])])).toEqual({
      name: "Issuer may sign certificates",
      state: "warning",
      text: "#4 is a v1 certificate: whether it is a CA cannot be stated",
    });
    // #3 (the root) as if signed by #2 (pathlen 0), with the leaf #1 below #3.
    expect(issuerLine(3, [link(1, [3]), link(3, [2]), link(2, [])]).text).toBe(
      "#2's path length 0 allows no intermediates below it; 1 here"
    );
  });
  test("an issuer found by its key, under another name, is a warning", () => {
    const { entries } = readInput(chain);
    const certs = new Map(entries.map((e) => [e.number, e.item as Certificate]));
    // #1 signed, as its key says, by the root's certificate rather than the intermediate it names.
    const links: CertLinks[] = [
      { number: 1, candidates: [], selfIssued: false, issuers: [3], byName: [] },
    ];
    const check = line(
      checksFor(entries[0]!, {
        at: NOW,
        zone: "utc",
        hostname: "",
        expected: "",
        crypto: true,
        chain: { links: new Map(links.map((l) => [l.number, l])), groups: [] },
        certs,
      }),
      "Signature"
    )!;
    expect(check.state).toBe("warning");
    expect(check.text).toContain("but it names its issuer as");
  });
  test("an unreadable critical extension fails, and the checks that need it say so", () => {
    const { entries } = readInput(chain);
    const certs = new Map(entries.map((e) => [e.number, e.item as Certificate]));
    /** The certificate with one extension replaced by a critical one its decoder cannot read. */
    const broken = (
      number: number,
      oid: string,
      key: "basicConstraints" | "names",
      value: number[]
    ): Certificate => {
      const cert = certs.get(number)!;
      const { decoded } = decodeExtensions(
        [{ oid, critical: true, value: new Uint8Array(value), at: 0 }],
        []
      );
      const info = { ...cert.info };
      delete info[key];
      return { ...cert, decoded: [...cert.decoded.filter((e) => e.oid !== oid), ...decoded], info };
    };
    // Basic constraints with CA:TRUE and a path length past 2^31; names holding an INTEGER.
    const inter = broken(
      2,
      OID.basicConstraints,
      "basicConstraints",
      [0x30, 0x0a, 0x01, 0x01, 0xff, 0x02, 0x05, 0x01, 0, 0, 0, 0]
    );
    const leafCert = broken(1, OID.subjectAltName, "names", [0x30, 0x03, 0x02, 0x01, 0x00]);
    const ctx: CheckContext = {
      at: NOW,
      zone: "utc",
      hostname: "example.test",
      expected: "",
      crypto: true,
      chain: {
        links: new Map(
          [1, 2].map((n): [number, CertLinks] => [
            n,
            { number: n, candidates: [], selfIssued: false, issuers: [n + 1], byName: [] },
          ])
        ),
        groups: [],
      },
      certs: new Map([...certs, [2, inter]]),
    };
    const interChecks = checksFor({ ...entries[1]!, item: inter }, ctx);
    expect(line(interChecks, "Critical extensions")).toEqual({
      name: "Critical extensions",
      state: "fail",
      text: "Cannot be read: Basic constraints. Software that cannot process a critical extension must reject the certificate",
    });
    const leafChecks = checksFor({ ...entries[0]!, item: leafCert }, ctx);
    expect(line(leafChecks, "Issuer may sign certificates")).toEqual({
      name: "Issuer may sign certificates",
      state: "fail",
      text: "#2's basic constraints cannot be read: whether it is a CA cannot be stated",
    });
    expect(line(leafChecks, "Hostname")).toEqual({
      name: "Hostname",
      state: "fail",
      text: "The subject alternative names cannot be read",
    });
    expect(line(leafChecks, "Critical extensions")!.text).toBe(
      "Cannot be read: Subject alternative names. Software that cannot process a critical extension must reject the certificate"
    );
  });
  test("no defined expiration", async () => {
    expect(line(await checks(fixtureText("no-expiry"), 1), "Validity period")!.text).toBe(
      "No defined expiration (RFC 5280 §4.1.2.5)"
    );
  });
  test("without Web Crypto, signatures and fingerprints are not checked", async () => {
    const all = await checks(chain, 1, { crypto: false, expected: "ab".repeat(32) });
    delete (all as unknown as { fingerprints?: unknown }).fingerprints;
    expect(line(all, "Signature")!.state).toBe("not-checked");
  });
  test("a request", async () => {
    const all = await checks(fixtureText("request"), 1);
    expect(all.map((check) => [check.name, check.state, check.text])).toEqual([
      ["Parsed", "pass", "PKCS #10 request"],
      ["Encoding", "pass", "Strict DER"],
      [
        "Signature",
        "pass",
        "The requester holds the private key. The request's names are not verified by anyone.",
      ],
      ["Critical extensions", "pass", "No critical extensions"],
    ]);
  });
  test("a block that fails shows only Parsed", async () => {
    const all = await checks("-----BEGIN CERTIFICATE-----\nMIIBCg==\n-----END CERTIFICATE-----", 1);
    expect(all).toEqual([
      { name: "Parsed", state: "fail", text: "#1: length at byte 1 runs past the end (4 bytes)" },
    ]);
  });
});

describe("matchFingerprint", () => {
  const fingerprints = {
    sha256: new Uint8Array(32).fill(0xab),
    sha1: new Uint8Array(20).fill(0xcd),
    spki: new Uint8Array(32).fill(0xef),
  };
  const all = [{ number: 1, fingerprints }];
  test("by length: hex ignoring case, Base64 and Base64url exactly", () => {
    expect(matchFingerprint("AB:".repeat(31) + "AB", all).text).toBe(
      "Matches the SHA-256 fingerprint of #1"
    );
    expect(matchFingerprint(toHex(fingerprints.sha1), all).text).toBe(
      "Matches the SHA-1 fingerprint of #1"
    );
    expect(matchFingerprint(toBase64(fingerprints.spki), all).text).toBe(
      "Matches the SPKI SHA-256 of #1"
    );
    expect(matchFingerprint(toBase64(fingerprints.spki, true), all).text).toBe(
      "Matches the SPKI SHA-256 of #1"
    );
    expect(matchFingerprint(toBase64(fingerprints.sha1).replace(/=$/, ""), all).state).toBe("pass");
    expect(matchFingerprint("00".repeat(32), all)).toEqual({
      name: "Expected fingerprint",
      state: "fail",
      text: "Matches no certificate here",
    });
    expect(matchFingerprint("abc", all).text).toBe("Not a SHA-256 or SHA-1 fingerprint");
  });
  test("Base64 with or without its padding, in either alphabet", () => {
    // Bytes whose Base64 holds both + and /, so the two alphabets differ.
    const spki = new Uint8Array(32).fill(0xfb);
    const pinned = [{ number: 1, fingerprints: { ...fingerprints, spki } }];
    const standard = toBase64(spki);
    expect(standard).toMatch(/[+/]/);
    for (const typed of [
      standard,
      standard.replace(/=+$/, ""),
      toBase64(spki, true),
      toBase64(spki, true) + "=",
    ])
      expect(matchFingerprint(typed, pinned).text).toBe("Matches the SPKI SHA-256 of #1");
  });
});

describe("resolveCheckAt", () => {
  // A zone one hour east of UTC that moves to two hours at 2026-03-29 01:00 UTC.
  const change = Date.UTC(2026, 2, 29, 1);
  const offsetAt = (ms: number) => (ms < change ? 60 : 120);
  test("empty is now; UTC as typed", () => {
    expect(resolveCheckAt("", "", "utc", NOW)).toEqual({ kind: "now" });
    expect(resolveCheckAt("2027-03-01", "12:00", "utc", NOW)).toEqual({
      kind: "at",
      ms: Date.UTC(2027, 2, 1, 12),
    });
    expect(resolveCheckAt("2027-03-01", "", "utc", NOW)).toEqual({
      kind: "at",
      ms: Date.UTC(2027, 2, 1),
    });
    expect(resolveCheckAt("", "06:00", "utc", NOW)).toEqual({
      kind: "at",
      ms: Date.UTC(2026, 11, 9, 6),
    });
    expect(resolveCheckAt("2027-02-30", "", "utc", NOW).kind).toBe("invalid");
    expect(resolveCheckAt("2027-03-01", "12:00:30", "utc", NOW)).toEqual({
      kind: "at",
      ms: Date.UTC(2027, 2, 1, 12, 0, 30),
    });
    const early = new Date(Date.UTC(2000, 0, 1));
    early.setUTCFullYear(50, 0, 1);
    expect(resolveCheckAt("0050-01-01", "", "utc", NOW)).toEqual({
      kind: "at",
      ms: early.getTime(),
    });
  });
  test("local time, with a skipped time resolved to its earlier instant", () => {
    expect(resolveCheckAt("2026-03-28", "12:00", "local", NOW, offsetAt)).toEqual({
      kind: "at",
      ms: Date.UTC(2026, 2, 28, 11),
    });
    const skipped = resolveCheckAt("2026-03-29", "02:30", "local", NOW, offsetAt);
    expect(skipped).toEqual({
      kind: "at",
      ms: Date.UTC(2026, 2, 29, 0, 30),
      note: "Check at falls in a clock change: the clock skips it, and the earlier instant is used",
    });
  });
  test("a repeated time resolves to its earlier instant", () => {
    const back = Date.UTC(2026, 9, 25, 1);
    const autumn = (ms: number) => (ms < back ? 120 : 60);
    expect(resolveCheckAt("2026-10-25", "02:30", "local", NOW, autumn)).toEqual({
      kind: "at",
      ms: Date.UTC(2026, 9, 25, 0, 30),
      note: "Check at falls in a clock change: it happens twice, and the earlier instant is used",
    });
  });
});
