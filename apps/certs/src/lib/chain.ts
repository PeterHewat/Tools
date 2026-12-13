/**
 * Chains: candidate issuers are proposed by key identifiers and names, and only a verified
 * signature links two certificates. Linked certificates form groups; a group that is a simple path
 * can be put in the order servers send it, leaf first.
 */

import { hex } from "./der.js";
import { namesMatch } from "./names.js";
import type { Verdict } from "./verify.js";
import type { Certificate } from "./x509.js";

export interface Numbered {
  /** The block's number in the input. */
  number: number;
  cert: Certificate;
}

export type Verify = (subject: Certificate, issuer: Certificate) => Promise<Verdict>;

export interface CertLinks {
  number: number;
  /** Other certificates proposed as issuers, each with what verifying against it gave. */
  candidates: { issuer: number; verdict: Verdict }[];
  /** Subject and issuer names match (RFC 5280's self-issued). */
  selfIssued: boolean;
  /** Its own key verified its signature (only checked when self-issued). */
  self?: Verdict;
  /** Supplied certificates whose signature over this one verifies, itself excluded. */
  issuers: number[];
  /** Issuers that could only be matched by name: no Web Crypto, or an algorithm it cannot check. */
  byName: number[];
}

export const isSelfSigned = (links: CertLinks): boolean => links.self?.state === "verified";

export interface Group {
  members: number[];
  /** Leaf first, then each issuer, when the group is a simple path. */
  order?: number[];
  /** A simple path already in that order. */
  inOrder: boolean;
  /** The earliest Not after in the group, in milliseconds. */
  earliest: number;
}

export interface Chain {
  links: Map<number, CertLinks>;
  groups: Group[];
}

const keyIdsMatch = (subject: Certificate, issuer: Certificate): boolean =>
  Boolean(
    subject.info.authorityKeyId &&
    issuer.info.subjectKeyId &&
    hex(subject.info.authorityKeyId) === hex(issuer.info.subjectKeyId)
  );

/** Links every certificate to the supplied ones that signed it. */
export async function buildChain(certs: Numbered[], verify: Verify): Promise<Chain> {
  const links = new Map<number, CertLinks>();
  await Promise.all(
    certs.map(async ({ number, cert }) => {
      const selfIssued = namesMatch(cert.subject, cert.issuer);
      const proposed = certs.filter(
        (other) =>
          other.number !== number &&
          (keyIdsMatch(cert, other.cert) || namesMatch(cert.issuer, other.cert.subject))
      );
      const [self, ...verdicts] = await Promise.all([
        selfIssued ? verify(cert, cert) : undefined,
        ...proposed.map((other) => verify(cert, other.cert)),
      ]);
      const candidates = proposed.map((other, i) => ({
        issuer: other.number,
        verdict: verdicts[i]!,
      }));
      links.set(number, {
        number,
        candidates,
        selfIssued,
        ...(self ? { self } : {}),
        issuers: candidates.filter((c) => c.verdict.state === "verified").map((c) => c.issuer),
        // Without a verdict either way, a name match is all there is.
        byName: candidates
          .filter(
            (c) =>
              c.verdict.state === "unsupported" &&
              namesMatch(cert.issuer, certs.find((o) => o.number === c.issuer)!.cert.subject)
          )
          .map((c) => c.issuer),
      });
    })
  );
  return { links, groups: groupsOf(certs, links) };
}

/** Certificates linked to `number` from below: those it issued. */
const subjectsOf = (links: Map<number, CertLinks>, number: number): number[] =>
  [...links.values()]
    .filter((l) => l.number !== number && (l.issuers.includes(number) || l.byName.includes(number)))
    .map((l) => l.number);

function groupsOf(certs: Numbered[], links: Map<number, CertLinks>): Group[] {
  const parent = new Map(certs.map(({ number }) => [number, number]));
  const find = (n: number): number => {
    while (parent.get(n) !== n) n = parent.get(n)!;
    return n;
  };
  for (const l of links.values())
    for (const issuer of [...l.issuers, ...l.byName]) parent.set(find(l.number), find(issuer));
  const byRoot = new Map<number, number[]>();
  for (const { number } of certs)
    byRoot.set(find(number), [...(byRoot.get(find(number)) ?? []), number]);
  const notAfter = new Map(certs.map(({ number, cert }) => [number, cert.notAfter.ms]));
  return [...byRoot.values()].map((members) => {
    const order = simplePath(members, links);
    return {
      members,
      ...(order ? { order } : {}),
      inOrder: Boolean(order && order.every((n, i) => i === 0 || n > order[i - 1]!)),
      earliest: Math.min(...members.map((n) => notAfter.get(n)!)),
    };
  });
}

/** The group leaf first when each certificate has at most one issuer and one subject in it. */
function simplePath(members: number[], links: Map<number, CertLinks>): number[] | undefined {
  const up = (n: number) => {
    const l = links.get(n)!;
    return [...new Set([...l.issuers, ...l.byName])].filter((i) => members.includes(i));
  };
  const down = (n: number) => subjectsOf(links, n).filter((s) => members.includes(s));
  if (members.some((n) => up(n).length > 1 || down(n).length > 1)) return undefined;
  const leaves = members.filter((n) => !down(n).length);
  if (leaves.length !== 1) return undefined;
  const order = [leaves[0]!];
  for (let next = up(order[0]!)[0]; next !== undefined; next = up(next)[0]) {
    if (order.includes(next)) return undefined;
    order.push(next);
  }
  return order.length === members.length ? order : undefined;
}

/**
 * RFC 5280 §6.1.4 (l) and (m): the intermediates between `issuer` and the leaf, through
 * `subject`, that are not self-issued. The leaf and self-issued certificates do not count; where
 * the certificates below fork, the longest count is taken.
 *
 * Each certificate is counted once and remembered, so the walk is linear. A link back to a
 * certificate already on the way down (copies of one root sign each other) is not followed: that
 * only happens between certificates sharing a key, and a chain does not count one twice.
 */
export function intermediatesBelow(links: Map<number, CertLinks>, subject: number): number {
  const below = new Map<number, number[]>();
  for (const l of links.values())
    for (const issuer of new Set([...l.issuers, ...l.byName]))
      if (issuer !== l.number) below.set(issuer, [...(below.get(issuer) ?? []), l.number]);
  const counted = new Map<number, number>();
  const onTheWay = new Set<number>();
  const count = (n: number): number => {
    const known = counted.get(n);
    if (known !== undefined) return known;
    onTheWay.add(n);
    const next = (below.get(n) ?? []).filter((s) => !onTheWay.has(s));
    const own = links.get(n)?.selfIssued ? 0 : 1;
    const result = next.length ? own + Math.max(...next.map(count)) : 0;
    onTheWay.delete(n);
    counted.set(n, result);
    return result;
  };
  return count(subject);
}

/** "#2", "#2 and #4", "#1, #2 and #4". */
export const joined = (numbers: number[]): string => {
  const names = numbers.map((n) => "#" + n);
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

/** How a certificate links, for its row in the Chain card. */
export function linkText(links: CertLinks, cert: Certificate): string {
  if (isSelfSigned(links))
    return cert.info.basicConstraints?.ca ? "self-signed" : "self-signed end-entity certificate";
  if (links.issuers.length) return `signed by ${joined(links.issuers)}`;
  if (links.byName.length) return `issuer ${joined(links.byName)}, by name only`;
  if (links.selfIssued) return "self-issued; not signed by its own key";
  return "issuer not supplied";
}
