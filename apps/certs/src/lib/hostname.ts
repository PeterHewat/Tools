/**
 * Hostname checks: the typed value reduced to a name, IP addresses read strictly, and DNS names
 * matched against the subject alternative names as RFC 9525 defines.
 */

import { formatIp, type GeneralName } from "./extensions.js";

export type Host =
  | { kind: "ip"; bytes: Uint8Array; text: string }
  | { kind: "dns"; name: string }
  | { kind: "invalid"; reason: string };

/** Strict dotted-quad IPv4: four decimal parts, no short forms, no leading zeros (octal). */
export function parseIpv4(text: string): Uint8Array | undefined {
  const parts = text.split(".");
  if (parts.length !== 4) return undefined;
  const bytes = new Uint8Array(4);
  for (const [i, part] of parts.entries()) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) return undefined;
    bytes[i] = Number(part);
  }
  return bytes;
}

/** IPv6 in any of its standard written forms (RFC 4291 §2.2), without a zone. */
export function parseIpv6(text: string): Uint8Array | undefined {
  if (!/^[\da-f:.]+$/i.test(text) || (text.match(/::/g) ?? []).length > 1) return undefined;
  let body = text;
  if (body.includes(".")) {
    // The last 32 bits written as IPv4 (`::ffff:192.0.2.1`) become two groups.
    const lastColon = body.lastIndexOf(":");
    const v4 = parseIpv4(body.slice(lastColon + 1));
    if (!v4) return undefined;
    const pair = (a: number, b: number) => ((a << 8) | b).toString(16);
    body = body.slice(0, lastColon + 1) + pair(v4[0]!, v4[1]!) + ":" + pair(v4[2]!, v4[3]!);
  }
  const group = (part: string) => (/^[\da-f]{1,4}$/i.test(part) ? parseInt(part, 16) : NaN);
  let groups: number[];
  if (body.includes("::")) {
    const [left, right] = body.split("::") as [string, string];
    const head = left ? left.split(":").map(group) : [];
    const rest = right ? right.split(":").map(group) : [];
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return undefined;
    groups = [...head, ...Array<number>(missing).fill(0), ...rest];
  } else groups = body.split(":").map(group);
  if (groups.length !== 8 || groups.some((g) => Number.isNaN(g))) return undefined;
  const bytes = new Uint8Array(16);
  groups.forEach((g, i) => {
    bytes[2 * i] = g >> 8;
    bytes[2 * i + 1] = g & 0xff;
  });
  return bytes;
}

/**
 * The name in what was typed: a scheme, user, path and port stripped (`https://host:443/path`
 * gives `host`, `[2001:db8::1]:443` gives `2001:db8::1`); IP addresses first, by a strict parser;
 * anything else a DNS name, lower-cased, without a trailing dot, internationalised names in their
 * `xn--` form by the browser's URL parser.
 */
export function reduceHost(typed: string): Host {
  let text = typed.trim().replace(/^[a-z][a-z\d+.-]*:\/\//i, "");
  text = text.replace(/[/?#].*$/s, "").replace(/^[^@]*@/, "");
  if (text.startsWith("[")) {
    const close = text.indexOf("]");
    if (close < 0)
      return { kind: "invalid", reason: "An IPv6 address in brackets needs its closing ]" };
    text = text.slice(1, close);
    const bytes = parseIpv6(text);
    return bytes
      ? { kind: "ip", bytes, text: formatIp(bytes) }
      : { kind: "invalid", reason: `${text} is not an IPv6 address` };
  }
  const colons = (text.match(/:/g) ?? []).length;
  if (colons === 1) text = text.replace(/:\d*$/, "");
  else if (colons > 1) {
    const bytes = parseIpv6(text);
    return bytes
      ? { kind: "ip", bytes, text: formatIp(bytes) }
      : { kind: "invalid", reason: `${text} is not an IPv6 address` };
  }
  if (!text) return { kind: "invalid", reason: "No host name" };
  const v4 = parseIpv4(text);
  if (v4) return { kind: "ip", bytes: v4, text: formatIp(v4) };
  let name = text.toLowerCase().replace(/\.$/, "");
  if (/[^\x20-\x7e]/.test(name)) {
    try {
      name = new URL("http://" + name).hostname.replace(/\.$/, "");
    } catch {
      return { kind: "invalid", reason: `${text} is not a host name` };
    }
  }
  // A last label of digits is an IP address written another way (127.1, 0x7f.1, octal, full-width
  // digits the URL parser read as one): refused.
  if (/(?:^|\.)(?:\d+|0x[\da-f]*)$/i.test(name))
    return {
      kind: "invalid",
      reason: `${text} is not a host name, nor an IPv4 address written as four decimal parts`,
    };
  // A wildcard belongs in a certificate, never in the name connected to.
  if (!/^[a-z\d_-]+(?:\.[a-z\d_-]+)*$/.test(name))
    return { kind: "invalid", reason: `${text} is not a host name` };
  return { kind: "dns", name };
}

export interface HostMatch {
  pass: boolean;
  text: string;
}

const listed = (names: string[]): string =>
  names.length <= 3
    ? names.join(", ")
    : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;

/** Matches a reduced host against the subject alternative names. */
export function matchHost(
  host: Host & { kind: "ip" | "dns" },
  names: GeneralName[] | undefined
): HostMatch {
  if (!names?.length)
    return { pass: false, text: "No subject alternative names; browsers ignore the common name" };
  if (host.kind === "ip") {
    const ips = names.filter((name): name is GeneralName & { kind: "IP" } => name.kind === "IP");
    const hit = ips.find(
      (name) =>
        name.bytes.length === host.bytes.length && name.bytes.every((b, i) => b === host.bytes[i])
    );
    if (hit) return { pass: true, text: `${host.text} matches IP address ${hit.value}` };
    return {
      pass: false,
      text: ips.length
        ? `${host.text} is not among the IP addresses (${listed(ips.map((ip) => ip.value))})`
        : `${host.text} is an IP address, and the certificate names none`,
    };
  }
  const dns = names.filter((name) => name.kind === "DNS").map((name) => name.value);
  const labels = host.name.split(".");
  let badWildcard: string | undefined;
  for (const value of dns) {
    const san = value.toLowerCase().replace(/\.$/, "");
    if (!san.includes("*")) {
      if (san === host.name)
        return { pass: true, text: `${host.name} matches ${value} as RFC 9525 defines` };
      continue;
    }
    const sanLabels = san.split(".");
    if (
      sanLabels[0] !== "*" ||
      sanLabels.slice(1).some((label) => label.includes("*")) ||
      sanLabels.length < 2
    ) {
      badWildcard ??= value;
      continue;
    }
    if (
      sanLabels.length === labels.length &&
      labels[0] !== "" &&
      sanLabels.slice(1).every((label, i) => label === labels[i + 1])
    )
      return { pass: true, text: `${host.name} matches ${value} as RFC 9525 defines` };
  }
  if (!dns.length)
    return { pass: false, text: `${host.name} is a DNS name, and the certificate names none` };
  return {
    pass: false,
    text:
      `${host.name} is not among the DNS names (${listed(dns)})` +
      (badWildcard
        ? `; ${badWildcard} never matches: a wildcard must be the whole leftmost label`
        : ""),
  };
}

// ---------- Punycode (RFC 3492), decoding only: names are shown, never encoded here ----------

const BASE = 36,
  T_MIN = 1,
  T_MAX = 26,
  SKEW = 38,
  DAMP = 700;

function adapt(delta: number, points: number, first: boolean): number {
  delta = first ? Math.floor(delta / DAMP) : delta >> 1;
  delta += Math.floor(delta / points);
  let k = 0;
  while (delta > ((BASE - T_MIN) * T_MAX) >> 1) {
    delta = Math.floor(delta / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * delta) / (delta + SKEW));
}

/** Decodes one Punycode label (without `xn--`); undefined when it is not valid Punycode. */
export function decodePunycode(input: string): string | undefined {
  const split = input.lastIndexOf("-");
  const output = split > 0 ? [...input.slice(0, split)].map((c) => c.codePointAt(0)!) : [];
  if (output.some((c) => c >= 0x80)) return undefined;
  let n = 128,
    i = 0,
    bias = 72;
  for (let at = split > 0 ? split + 1 : 0; at < input.length;) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (at >= input.length) return undefined;
      const c = input.charCodeAt(at++);
      const digit =
        c >= 48 && c <= 57
          ? c - 22
          : c >= 65 && c <= 90
            ? c - 65
            : c >= 97 && c <= 122
              ? c - 97
              : BASE;
      if (digit >= BASE) return undefined;
      i += digit * w;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
      if (i > 0x7fffffff) return undefined;
    }
    bias = adapt(i - old, output.length + 1, old === 0);
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    if (n > 0x10ffff) return undefined;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}

/** A name with each `xn--` label shown in Unicode; undefined when it has none to decode. */
export function unicodeName(name: string): string | undefined {
  if (!/(?:^|\.)xn--/i.test(name)) return undefined;
  const labels = name
    .split(".")
    .map((label) => (/^xn--/i.test(label) ? decodePunycode(label.slice(4).toLowerCase()) : label));
  return labels.every((label) => label !== undefined) ? labels.join(".") : undefined;
}
