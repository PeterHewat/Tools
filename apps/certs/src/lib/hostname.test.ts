/** Fixtures: see x509.test.ts for the OpenSSL commands that made them. */
import { describe, expect, test } from "bun:test";
import { formatIp } from "./extensions.js";
import {
  decodePunycode,
  matchHost,
  parseIpv4,
  parseIpv6,
  reduceHost,
  unicodeName,
  type Host,
} from "./hostname.js";
import { fixture } from "./test-fixtures.js";
import { parseCertificate } from "./x509.js";

const v6 = (text: string) => {
  const bytes = parseIpv6(text);
  return bytes && formatIp(bytes);
};

describe("IP parsers", () => {
  test("IPv4 is four decimal parts only", () => {
    expect(parseIpv4("192.0.2.1")).toEqual(new Uint8Array([192, 0, 2, 1]));
    for (const bad of ["127.1", "010.0.0.1", "256.0.0.1", "1.2.3", "1.2.3.4.5", "0x7f.0.0.1", ""])
      expect(parseIpv4(bad)).toBeUndefined();
  });
  test("IPv6 in its standard forms", () => {
    expect(v6("2001:db8::1")).toBe("2001:db8::1");
    expect(v6("2001:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::1");
    expect(v6("::")).toBe("::");
    expect(v6("::1")).toBe("::1");
    expect(v6("::ffff:192.0.2.1")).toBe("::ffff:c000:201");
    expect(v6("1:2:3:4:5:6:192.0.2.1")).toBe("1:2:3:4:5:6:c000:201");
    for (const bad of [
      "1::2::3",
      "12345::1",
      "1:2:3:4:5:6:7",
      "1:2:3:4:5:6:7:8:9",
      "fe80::1%eth0",
      "::1.2.3",
    ])
      expect(parseIpv6(bad)).toBeUndefined();
  });
});

describe("reduceHost", () => {
  const dns = (name: string): Host => ({ kind: "dns", name });
  test("strips schemes, users, paths and ports", () => {
    expect(reduceHost("https://WWW.Example.test:443/path?q#f")).toEqual(dns("www.example.test"));
    expect(reduceHost("user@host.example:8443")).toEqual(dns("host.example"));
    expect(reduceHost("example.test.")).toEqual(dns("example.test"));
  });
  test("IP addresses before anything else, bracketed IPv6 included", () => {
    expect(reduceHost("[2001:db8::1]:443")).toMatchObject({ kind: "ip", text: "2001:db8::1" });
    expect(reduceHost("https://192.0.2.1:8080/")).toMatchObject({ kind: "ip", text: "192.0.2.1" });
    expect(reduceHost("2001:db8:0:0::1")).toMatchObject({ kind: "ip", text: "2001:db8::1" });
  });
  test("short and octal IPv4 forms are refused, not read as IP addresses", () => {
    expect(reduceHost("127.1").kind).toBe("invalid");
    expect(reduceHost("0x7f.0.0.1").kind).toBe("invalid");
  });
  test("an internationalised name becomes its xn-- form", () => {
    expect(reduceHost("Bücher.example")).toEqual(dns("xn--bcher-kva.example"));
  });
  test("a wildcard is not a name anyone connects to", () => {
    expect(reduceHost("*.example.test")).toEqual({
      kind: "invalid",
      reason: "*.example.test is not a host name",
    });
  });
  test("full-width digits and dots are an IP address written another way: refused", () => {
    expect(reduceHost("１２７．０．０．１")).toEqual({
      kind: "invalid",
      reason:
        "１２７．０．０．１ is not a host name, nor an IPv4 address written as four decimal parts",
    });
    expect(reduceHost("ｅｘａｍｐｌｅ．ｔｅｓｔ")).toEqual(dns("example.test"));
  });
});

describe("matchHost (RFC 9525)", () => {
  const wildcard = parseCertificate(fixture("wildcard-idn")[0]!).info.names;
  const host = (typed: string) => reduceHost(typed) as Host & { kind: "dns" | "ip" };
  test("a wildcard stands for exactly one whole leftmost label", () => {
    expect(matchHost(host("www.example.test"), wildcard)).toEqual({
      pass: true,
      text: "www.example.test matches *.example.test as RFC 9525 defines",
    });
    expect(matchHost(host("example.test"), wildcard).pass).toBe(false);
    expect(matchHost(host("a.b.example.test"), wildcard).pass).toBe(false);
  });
  test("a wildcard elsewhere never matches, and the line says why", () => {
    const result = matchHost(host("www.example.org"), wildcard);
    expect(result.pass).toBe(false);
    expect(result.text).toContain(
      "w*.example.org never matches: a wildcard must be the whole leftmost label"
    );
  });
  test("IDN names match in their xn-- form, ignoring case", () => {
    expect(matchHost(host("BÜCHER.example"), wildcard).pass).toBe(true);
  });
  test("IP addresses match IP names only, as bytes", () => {
    const ips = parseCertificate(fixture("ip-only")[0]!).info.names;
    expect(matchHost(host("2001:0db8::0001"), ips).pass).toBe(true);
    expect(matchHost(host("192.0.2.1"), ips).text).toBe("192.0.2.1 matches IP address 192.0.2.1");
    expect(matchHost(host("192.0.2.2"), ips).pass).toBe(false);
    expect(matchHost(host("192.0.2.1"), wildcard).text).toBe(
      "192.0.2.1 is an IP address, and the certificate names none"
    );
  });
  test("the common name is not used", () => {
    expect(matchHost(host("v1.example.test"), undefined)).toEqual({
      pass: false,
      text: "No subject alternative names; browsers ignore the common name",
    });
  });
});

describe("punycode", () => {
  test("decodes RFC 3492 labels", () => {
    expect(decodePunycode("bcher-kva")).toBe("bücher");
    expect(decodePunycode("mnchen-3ya")).toBe("münchen");
    expect(decodePunycode("wgv71a119e")).toBe("日本語");
    expect(unicodeName("xn--bcher-kva.example")).toBe("bücher.example");
    expect(unicodeName("example.test")).toBeUndefined();
    expect(decodePunycode("!!")).toBeUndefined();
    // Characters between the digit and letter ranges are not digits.
    for (const bad of ["a-/", "a-:", "a-@", "a-[", "a-{"])
      expect(decodePunycode(bad)).toBeUndefined();
  });
});
