/** Fixtures: see x509.test.ts for the OpenSSL commands that made them. */
import { describe, expect, test } from "bun:test";
import { toBase64 } from "@tools/bytes";
import { errorAt, fileToText, readInput, removeBlock, splitInput } from "./input.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nameLabel } from "./names.js";
import { fixture, fixtureText } from "./test-fixtures.js";

const chain = fixtureText("example-chain");
const [leaf, inter, root] = fixture("example-chain");
const b64 = (der: Uint8Array) => toBase64(der);

describe("splitInput", () => {
  test("reads PEM blocks in order, with their place in the text", () => {
    const blocks = splitInput(chain);
    expect(blocks.map((block) => block.kind)).toEqual([
      "certificate",
      "certificate",
      "certificate",
    ]);
    expect(chain.slice(blocks[0]!.from, blocks[0]!.from + 27)).toBe("-----BEGIN CERTIFICATE-----");
    expect(chain.slice(0, blocks[0]!.to).endsWith("-----END CERTIFICATE-----")).toBe(true);
  });
  test("an s_client transcript: text outside blocks and hex Session-IDs are ignored", () => {
    const transcript = `CONNECTED(00000003)
---
Certificate chain
 0 s:CN = example.test
${fixtureText("example-chain").split("-----END CERTIFICATE-----")[0]}-----END CERTIFICATE-----
---
SSL-Session:
    Session-ID: 4F0B2C9D7A1E33AB5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3
`;
    const blocks = splitInput(transcript);
    expect(blocks.length).toBe(1);
    expect(blocks[0]!.kind).toBe("certificate");
  });
  test("skips other PEM blocks with a reason, and flags private keys", () => {
    const text = [
      "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----",
      "-----BEGIN X509 CRL-----\nAAAA\n-----END X509 CRL-----",
      "-----BEGIN SOMETHING ELSE-----\nAAAA\n-----END SOMETHING ELSE-----",
      "-----BEGIN ENCRYPTED PRIVATE KEY-----\nnot parsed\n-----END ENCRYPTED PRIVATE KEY-----",
      "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\nnot parsed\n-----END RSA PRIVATE KEY-----",
    ].join("\n");
    expect(splitInput(text).map((block) => [block.kind, block.reason])).toEqual([
      ["skipped", "JWT reads public keys"],
      ["skipped", "CRLs are not read yet"],
      ["skipped", "not a certificate or a request"],
      ["private-key", undefined],
      ["private-key", undefined],
    ]);
  });
  test("any label naming a private key is flagged, wherever the words sit in it", () => {
    const text = [
      "-----BEGIN PGP PRIVATE KEY BLOCK-----\nnot parsed\n-----END PGP PRIVATE KEY BLOCK-----",
      "-----BEGIN OPENSSH PRIVATE KEY-----\nnot parsed",
      "-----BEGIN PRIVATE KEY BLOCK-----\nnot parsed",
    ].join("\n");
    expect(splitInput(text).map((block) => [block.kind, block.errorAt])).toEqual([
      ["private-key", undefined],
      ["private-key", undefined],
      ["private-key", undefined],
    ]);
  });
  test("bare Base64, as x5c and consoles give it", () => {
    const blocks = splitInput(`${b64(leaf!)}\n\n${b64(inter!).replace(/.{64}/g, "$&\n")}\n`);
    expect(blocks.map((block) => [block.kind, block.label])).toEqual([
      ["certificate", "Base64"],
      ["certificate", "Base64"],
    ]);
    expect(splitInput(b64(fixture("request")[0]!))[0]!.kind).toBe("request");
    // Text that happens to be Base64, and a truncated value, are not blocks.
    expect(splitInput("hello world\nSGVsbG8=\n" + b64(leaf!).slice(0, 200))).toEqual([]);
  });
  test("JSON: an array, an x5c header and a JWK Set", () => {
    expect(splitInput(JSON.stringify([b64(leaf!), b64(inter!)])).length).toBe(2);
    const header = JSON.stringify(
      { alg: "ES384", x5c: [b64(leaf!), b64(inter!), b64(root!)] },
      null,
      2
    );
    const blocks = splitInput(header);
    expect(blocks.map((block) => block.kind)).toEqual([
      "certificate",
      "certificate",
      "certificate",
    ]);
    expect(header.slice(blocks[1]!.from, blocks[1]!.to)).toBe(JSON.stringify(b64(inter!)));
    const jwks = JSON.stringify({ keys: [{ kty: "EC", x5c: [b64(leaf!)] }, { kty: "RSA" }] });
    expect(splitInput(jwks).length).toBe(1);
    expect(splitInput('{"alg":"HS256"}')).toEqual([]);
  });
});

describe("PKCS #7 bundles and trusted certificates", () => {
  const subjects = (text: string) =>
    readInput(text).entries.map((e) =>
      e.item?.kind === "certificate" ? nameLabel(e.item.subject) : e.error
    );
  const chainSubjects = subjects(chain);

  test("a certificates-only bundle is one block and an entry for each certificate", () => {
    const text = fixtureText("pkcs7-bundle");
    expect(splitInput(text).map((b) => [b.kind, b.label])).toEqual([["bundle", "PKCS7"]]);
    const { entries } = readInput(text);
    expect(
      entries.map((e) => [e.number, e.block.inBundle?.index, e.block.inBundle?.count])
    ).toEqual([
      [1, 0, 3],
      [2, 1, 3],
      [3, 2, 3],
    ]);
    expect(entries.every((e) => e.block.from === 0 && !e.block.ignored)).toBe(true);
    // The same certificates as the chain they were bundled from, in the same order.
    expect(subjects(text)).toEqual(chainSubjects);
    expect(entries.map((e) => e.item!.der)).toEqual([leaf, inter, root]);
  });

  test("numbers go on after a bundle", () => {
    const text = fixtureText("pkcs7-bundle") + "\n" + fixtureText("isrg-root-x1");
    expect(readInput(text).entries.map((e) => e.number)).toEqual([1, 2, 3, 4]);
  });

  test("a signed message: its certificate is read, its content and signer said to be ignored", () => {
    const { entries } = readInput(fixtureText("cms-signed"));
    expect(entries.map((e) => [e.block.label, e.block.ignored])).toEqual([
      ["CMS", "signed content, 1 signer info"],
    ]);
    expect(subjects(fixtureText("cms-signed"))).toEqual(["Fixture signer"]);
  });

  test("a bundle as bare Base64 and as a DER file", () => {
    const der = new Uint8Array(readFileSync(join(import.meta.dir, "fixtures", "pkcs7-bundle.p7b")));
    expect(subjects(b64(der))).toEqual(chainSubjects);
    const file = fileToText(der, "chain.p7b");
    expect("text" in file && file.text.startsWith("# chain.p7b\n-----BEGIN PKCS7-----")).toBe(true);
    expect(subjects((file as { text: string }).text)).toEqual(chainSubjects);
  });

  test("what is not a bundle of certificates says why, at the byte at fault", () => {
    const data = "-----BEGIN PKCS7-----\nMA0GCSqGSIb3DQEHAaAA\n-----END PKCS7-----";
    const [entry] = readInput(data).entries;
    expect(entry!.block.kind).toBe("skipped");
    expect(entry!.error).toBe("#1 (lines 1–3): a PKCS #7 data holds no certificates to read");
    expect(entry!.errorOffset).toBeGreaterThan(21);
    const broken = readInput("-----BEGIN PKCS7-----\nAAAA\n-----END PKCS7-----").entries[0]!;
    expect(broken.error).toMatch(/^#1 \(lines 1–3\): /);
  });

  test("a trusted certificate is read without OpenSSL's trust settings", () => {
    const text = fixtureText("trusted-certificate");
    const [entry] = readInput(text).entries;
    expect([entry!.block.kind, entry!.block.ignored]).toEqual([
      "certificate",
      "OpenSSL's trust settings",
    ]);
    expect(entry!.item!.der).toEqual(fixture("isrg-root-x1")[0]!);
  });
});

describe("readInput", () => {
  test("numbers every block and parses certificates and requests", () => {
    const text = `${chain}\n-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n${fixtureText("request")}`;
    const { entries } = readInput(text);
    expect(entries.map((entry) => [entry.number, entry.block.kind, entry.item?.kind])).toEqual([
      [1, "certificate", "certificate"],
      [2, "certificate", "certificate"],
      [3, "certificate", "certificate"],
      [4, "skipped", undefined],
      [5, "request", "request"],
    ]);
  });
  test("a broken block fails alone, and its byte maps to the Base64 character holding it", () => {
    const der = leaf!.slice(0, leaf!.length - 20);
    const broken = `-----BEGIN CERTIFICATE-----\n${b64(der).replace(/.{64}/g, "$&\n")}\n-----END CERTIFICATE-----`;
    const text = `${broken}\n${fixtureText("v1")}`;
    const { entries } = readInput(text);
    expect(entries[0]!.error).toMatch(/^#1: length at byte 1 runs past the end \(\d+ bytes\)$/);
    expect(entries[1]!.item?.kind).toBe("certificate");
    // Byte 1 is in the second Base64 character of the body.
    expect(entries[0]!.errorOffset).toBe(28 + 1);
  });
  test("not Base64 names the block's lines and the line at fault", () => {
    const text = "\n-----BEGIN CERTIFICATE-----\nMIIB\nMI!B\n-----END CERTIFICATE-----\n";
    const [entry] = readInput(text).entries;
    expect(entry!.error).toBe("#1 (lines 2–5): not Base64 at line 4");
    expect(text[entry!.errorOffset!]).toBe("!");
  });
  test("thousands of blocks without an END line are read in linear time", () => {
    const text = "-----BEGIN X-----\n".repeat(16_000);
    const started = performance.now();
    const { entries } = readInput(text);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(entries.length).toBe(16_000);
    expect(entries[15_999]!.error).toBe("#16000 (lines 16000–16001): no -----END X----- line");
  });
  test("a block's END line is found even where the next BEGIN starts in its dashes", () => {
    const text = "-----BEGIN A-----\nAAAA\n-----END A-----BEGIN B-----\nAAAA\n-----END B-----";
    expect(splitInput(text)[0]).toMatchObject({
      label: "A",
      reason: "not a certificate or a request",
    });
  });
  test("thousands of JSON strings that are not Base64 are read in linear time", () => {
    const text = JSON.stringify(
      { x5c: Array.from({ length: 8000 }, () => "not base64!") },
      null,
      1
    );
    const started = performance.now();
    const { entries } = readInput(text);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(entries.length).toBe(8000);
    expect(entries[7999]!.error).toBe("#8000 (lines 8002–8002): not Base64 at line 8002");
  });
  test("shows at most 200 certificates and counts the rest", () => {
    const many = Array.from({ length: 203 }, () => fixtureText("v1")).join("\n");
    const result = readInput(many);
    expect(result.entries.length).toBe(200);
    expect(result.leftOut).toBe(3);
  });
  test("a corrupted block is that block's error, never an exception", () => {
    const wrap = (der: Uint8Array, label: string) =>
      `-----BEGIN ${label}-----\n${b64(der)}\n-----END ${label}-----`;
    const request = fixture("request")[0]!;
    const v1 = fixtureText("v1");
    for (const [der, label] of [
      [leaf, "CERTIFICATE"],
      [request, "CERTIFICATE REQUEST"],
    ] as const) {
      for (const mask of [0x01, 0x20, 0x41, 0x80, 0xff]) {
        for (let i = 0; i < der.length; i++) {
          const flipped = der.slice();
          flipped[i]! ^= mask;
          const { entries } = readInput(`${wrap(flipped, label)}\n${v1}`);
          expect(entries.length).toBe(2);
          expect(entries[1]!.item?.kind).toBe("certificate");
          // Bare Base64 goes through the structure sniffing instead.
          readInput(b64(flipped));
        }
      }
    }
    // A SEQUENCE written as primitive, as bare Base64 and as PEM.
    expect(() => readInput("EAA=")).not.toThrow();
    expect(readInput(wrap(new Uint8Array([0x10, 0x00]), "CERTIFICATE")).entries[0]!.error).toBe(
      "#1: SEQUENCE at byte 0 is not constructed"
    );
    // Nesting far deeper than any certificate stops with an error, not by exhausting the stack.
    const nested = (depth: number): Uint8Array => {
      let inner = new Uint8Array(0);
      for (let i = 0; i < depth; i++) {
        const length = inner.length;
        const header =
          length < 0x80
            ? [0x30, length]
            : length < 0x100
              ? [0x30, 0x81, length]
              : length < 0x10000
                ? [0x30, 0x82, length >> 8, length & 0xff]
                : [0x30, 0x83, length >> 16, (length >> 8) & 0xff, length & 0xff];
        inner = new Uint8Array([...header, ...inner]);
      }
      return inner;
    };
    const [entry] = readInput(wrap(nested(2_000), "CERTIFICATE")).entries;
    expect(entry!.error).toMatch(/^#1: .*nested too deeply/);
    expect(() => readInput(b64(nested(2_000)))).not.toThrow();
    // Thousands of inputs: well past the usual limit when the machine is busy.
  }, 60_000);
  test("JSON strings with escapes are read as the strings they stand for", () => {
    const escaped = JSON.stringify({ x5c: [b64(root)] }).replaceAll("/", "\\/");
    expect(escaped).toContain("\\/");
    const [entry] = readInput(escaped).entries;
    expect(entry!.item?.kind).toBe("certificate");
    const broken = `{"x5c":["MII\\/!"]}`;
    const [bad] = readInput(broken).entries;
    expect(bad!.error).toMatch(/^#1 \(lines 1–1\): not Base64/);
    expect(bad!.errorOffset).toBe(broken.indexOf("MII"));
  });
});

describe("mapping and editing", () => {
  test("errorAt counts four characters for three bytes, skipping line breaks", () => {
    const text =
      "-----BEGIN CERTIFICATE-----\n" +
      "A".repeat(64) +
      "\n" +
      "B".repeat(8) +
      "\n-----END CERTIFICATE-----";
    const [block] = splitInput(text);
    expect(errorAt(text, block!, 0)).toBe(28);
    expect(errorAt(text, block!, 48)).toBe(28 + 65);
    expect(errorAt(text, block!, 49)).toBe(28 + 66);
  });
  test("removeBlock deletes a private key block and its line break", () => {
    const text = "a\n-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\nb";
    const [block] = splitInput(text);
    expect(removeBlock(text, block!)).toBe("a\nb");
  });
  test("a DER file becomes PEM under the label its structure takes", () => {
    const certificate = fileToText(leaf!, "leaf.cer");
    expect(
      "text" in certificate &&
        certificate.text.startsWith("# leaf.cer\n-----BEGIN CERTIFICATE-----\n")
    ).toBe(true);
    const request = fileToText(fixture("request")[0]!, "req.der");
    expect("text" in request && request.text.includes("-----BEGIN CERTIFICATE REQUEST-----")).toBe(
      true
    );
    expect(fileToText(new TextEncoder().encode(chain), "chain.pem")).toEqual({ text: chain });
    expect(fileToText(leaf!, "bundle.p12")).toEqual({
      error:
        "bundle.p12: PKCS #12 is password-protected and holds private keys. Export the certificate as PEM.",
    });
    // A PFX by structure: INTEGER 3, then a ContentInfo (data).
    const pfx = new Uint8Array([
      0x30, 0x10, 0x02, 0x01, 0x03, 0x30, 0x0b, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d,
      0x01, 0x07, 0x01,
    ]);
    expect(fileToText(pfx, "store.bin")).toEqual({
      error:
        "store.bin: PKCS #12 is password-protected and holds private keys. Export the certificate as PEM.",
    });
  });
});
