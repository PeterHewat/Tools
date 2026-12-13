/** Fixtures: see x509.test.ts and verify.test.ts for the OpenSSL commands that made them. */
import { describe, expect, test } from "bun:test";
import {
  buildChain,
  intermediatesBelow,
  linkText,
  type CertLinks,
  type Numbered,
} from "./chain.js";
import { fixture } from "./test-fixtures.js";
import { verifySignature } from "./verify.js";
import { parseCertificate, type Certificate } from "./x509.js";

const verify = (subject: Certificate, issuer: Certificate) =>
  verifySignature(subject, issuer.publicKey);
const [leaf, inter, root] = fixture("example-chain").map(parseCertificate);
const numbered = (...certs: Certificate[]): Numbered[] =>
  certs.map((cert, i) => ({ number: i + 1, cert }));

describe("buildChain", () => {
  test("links the example chain by verified signatures, in order", async () => {
    const chain = await buildChain(numbered(leaf!, inter!, root!), verify);
    expect(chain.links.get(1)!.issuers).toEqual([2]);
    expect(chain.links.get(2)!.issuers).toEqual([3]);
    expect(linkText(chain.links.get(1)!, leaf!)).toBe("signed by #2");
    expect(linkText(chain.links.get(3)!, root!)).toBe("self-signed");
    expect(chain.groups).toEqual([
      { members: [1, 2, 3], order: [1, 2, 3], inOrder: true, earliest: leaf!.notAfter.ms },
    ]);
  });
  test("finds the order of a chain given root first", async () => {
    const chain = await buildChain(numbered(root!, inter!, leaf!), verify);
    expect(chain.groups[0]!.order).toEqual([3, 2, 1]);
    expect(chain.groups[0]!.inOrder).toBe(false);
  });
  test("certificates that do not link are groups of their own", async () => {
    const [v1] = fixture("v1").map(parseCertificate);
    const chain = await buildChain(numbered(leaf!, v1!), verify);
    expect(chain.groups.map((group) => group.members)).toEqual([[1], [2]]);
    expect(linkText(chain.links.get(1)!, leaf!)).toBe("issuer not supplied");
  });
  test("self-issued: signed by the root, not by its own key", async () => {
    const [next] = fixture("self-issued").map(parseCertificate);
    const chain = await buildChain(numbered(root!, next!), verify);
    const links = chain.links.get(2)!;
    expect(links.selfIssued).toBe(true);
    expect(links.self?.state).toBe("failed");
    expect(linkText(links, next!)).toBe("signed by #1");
    const alone = await buildChain(numbered(next!), verify);
    expect(linkText(alone.links.get(1)!, next!)).toBe("self-issued; not signed by its own key");
  });
  test("a self-signed certificate that is not a CA says so", async () => {
    const [ed] = fixture("ed25519").map(parseCertificate);
    const chain = await buildChain(numbered(ed!), verify);
    expect(linkText(chain.links.get(1)!, ed!)).toBe("self-signed end-entity certificate");
  });
  test("without Web Crypto, issuers are found by name only", async () => {
    const chain = await buildChain(numbered(leaf!, inter!, root!), async () => ({
      state: "unsupported",
      reason: "Web Crypto needs HTTPS or localhost",
    }));
    expect(linkText(chain.links.get(1)!, leaf!)).toBe("issuer #2, by name only");
    expect(chain.groups[0]!.order).toEqual([1, 2, 3]);
  });
  test("a group that forks has no order", async () => {
    // Two leaves signed by the same intermediate.
    const chain = await buildChain(numbered(leaf!, leaf!, inter!), verify);
    expect(chain.groups[0]!.members).toEqual([1, 2, 3]);
    expect(chain.groups[0]!.order).toBeUndefined();
  });
});

describe("intermediatesBelow", () => {
  const link = (number: number, issuer: number | undefined, selfIssued = false): CertLinks => ({
    number,
    candidates: [],
    selfIssued,
    issuers: issuer === undefined ? [] : [issuer],
    byName: [],
  });
  test("counts intermediates below an issuer, skipping self-issued ones and the leaf", () => {
    // 1 root ← 2 ← 3 (self-issued) ← 4 ← 5 leaf
    const links = new Map(
      [link(1, undefined), link(2, 1), link(3, 2, true), link(4, 3), link(5, 4)].map((l) => [
        l.number,
        l,
      ])
    );
    expect(intermediatesBelow(links, 2)).toBe(2);
    expect(intermediatesBelow(links, 4)).toBe(1);
    expect(intermediatesBelow(links, 5)).toBe(0);
  });
  test("takes the longest count where the certificates below fork", () => {
    // 1 root ← 2 ← 3 leaf, and 1 ← 4 ← 5 ← 6 leaf
    const links = new Map(
      [link(1, undefined), link(2, 1), link(3, 2), link(4, 1), link(5, 4), link(6, 5)].map((l) => [
        l.number,
        l,
      ])
    );
    expect(intermediatesBelow(links, 1)).toBe(3);
    expect(intermediatesBelow(links, 4)).toBe(2);
  });
  test("stays fast when copies of one self-signed root all sign each other", () => {
    // 14 copies: every one is an issuer of every other, so the links are a complete graph.
    const n = 14;
    const all = Array.from({ length: n }, (_, i) => i + 1);
    const links = new Map(
      all.map((number): [number, CertLinks] => [
        number,
        { ...link(number, undefined, true), issuers: all.filter((i) => i !== number) },
      ])
    );
    links.set(n + 1, { ...link(n + 1, undefined), issuers: all });
    links.set(n + 2, link(n + 2, n + 1));
    const started = performance.now();
    for (const number of all) expect(intermediatesBelow(links, number)).toBe(1);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
