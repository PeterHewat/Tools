/**
 * Fixtures: see x509.test.ts for most commands. Also:
 * pss-mgf1.pem (a PSS signature whose MGF1 hash differs from its hash):
 *   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out mgf.key
 *   openssl req -x509 -new -key mgf.key -sha256 -sigopt rsa_padding_mode:pss -sigopt rsa_mgf1_md:sha512 -sigopt rsa_pss_saltlen:32 -subj "/CN=MGF1 Example" $range -config ext.cnf -extensions root -out pss-mgf1.pem
 * sha1.pem (signed by the example root) and md5.pem (self-signed):
 *   openssl x509 -req -in plain.csr -CA root.pem -CAkey root.key -sha1 -set_serial 10 $range -extfile ext.cnf -extensions plain -out sha1.pem
 *   openssl req -x509 -new -key plain.key -md5 -subj "/CN=md5.example.test" $range -config ext.cnf -extensions plain -out md5.pem
 * self-issued.pem (the root's name on a new key, signed by the root's key):
 *   openssl req -new -key next.key -subj "/O=Tools Example/CN=Example Root CA" -out next.csr
 *   openssl x509 -req -in next.csr -CA root.pem -CAkey root.key -sha256 -set_serial 20 $range -extfile ext.cnf -extensions selfissued -out self-issued.pem
 * ed25519.pem (c.cnf: CN=ed25519.example.test, [x] basicConstraints=critical,CA:FALSE):
 *   openssl genpkey -algorithm ED25519 -out ed.key
 *   openssl req -x509 -new -key ed.key -config c.cnf -extensions x $range -out ed25519.pem
 */
import { describe, expect, test } from "bun:test";
import { fromHex } from "@tools/bytes";
import { hex, parseDer } from "./der.js";
import { readSpki } from "./key.js";
import { fixture } from "./test-fixtures.js";
import { ecdsaRaw, verifySignature } from "./verify.js";
import { parseCertificate, parseRequest } from "./x509.js";

const certs = (name: string) => fixture(name).map(parseCertificate);
const [leaf, inter, root] = certs("example-chain");

describe("verifySignature", () => {
  test("the example chain: ECDSA P-384, RSA and the root's own signature", async () => {
    expect(await verifySignature(leaf!, inter!.publicKey)).toEqual({ state: "verified" });
    expect(await verifySignature(inter!, root!.publicKey)).toEqual({ state: "verified" });
    expect(await verifySignature(root!, root!.publicKey)).toEqual({ state: "verified" });
    expect(await verifySignature(leaf!, root!.publicKey)).toEqual({
      state: "failed",
      reason: "the key is RSA, not EC",
    });
  });
  test("a changed signed byte fails", async () => {
    const tbs = inter!.tbs.slice();
    tbs[tbs.length - 5]! ^= 1;
    expect(await verifySignature({ ...inter!, tbs }, root!.publicKey)).toEqual({ state: "failed" });
  });
  test("Ed25519", async () => {
    const [ed] = certs("ed25519");
    expect(await verifySignature(ed!, ed!.publicKey)).toEqual({ state: "verified" });
  });
  test("SHA-1 verifies; MD5 is not supported", async () => {
    const [sha1] = certs("sha1");
    const [md5] = certs("md5");
    expect(await verifySignature(sha1!, root!.publicKey)).toEqual({ state: "verified" });
    expect(await verifySignature(md5!, md5!.publicKey)).toEqual({
      state: "unsupported",
      reason: "MD5 is not supported",
    });
  });
  test("a PSS-restricted key is re-wrapped as rsaEncryption and verifies", async () => {
    const [pss] = certs("pss");
    expect(await verifySignature(pss!, pss!.publicKey)).toEqual({ state: "verified" });
  });
  test("a PSS key whose parameters do not allow the signature fails", async () => {
    const [pss] = certs("pss");
    // The key's hash, SHA-256 (…040201), turned into SHA-384 (…040202).
    const der = hex(pss!.publicKey.der).replace("0609608648016503040201", "0609608648016503040202");
    const changed = readSpki(parseDer(fromHex(der), []).node, 0);
    expect(await verifySignature(pss!, changed)).toEqual({
      state: "failed",
      reason: "The key's PSS parameters do not allow this signature",
    });
  });
  test("an MGF1 hash that differs from the hash is not checked", async () => {
    const [mgf] = certs("pss-mgf1");
    expect(await verifySignature(mgf!, mgf!.publicKey)).toEqual({
      state: "unsupported",
      reason: "Web Crypto needs the MGF1 hash to equal the hash",
    });
  });
  test("self-issued: the root's key verifies it, its own key does not", async () => {
    const [next] = certs("self-issued");
    expect(await verifySignature(next!, root!.publicKey)).toEqual({ state: "verified" });
    expect((await verifySignature(next!, next!.publicKey)).state).toBe("failed");
  });
  test("a request is verified with its own key", async () => {
    const request = parseRequest(fixture("request")[0]!);
    expect(await verifySignature(request, request.publicKey)).toEqual({ state: "verified" });
  });
  test("real chain: Let's Encrypt R12 is signed by ISRG Root X1", async () => {
    const [isrg] = certs("isrg-root-x1");
    const [r12] = certs("lets-encrypt-r12");
    expect(await verifySignature(r12!, isrg!.publicKey)).toEqual({ state: "verified" });
  });
});

describe("ecdsaRaw", () => {
  test("pads and strips r and s to the curve's size", () => {
    // SEQUENCE { INTEGER 00 ff, INTEGER 01 }
    expect(hex(ecdsaRaw(fromHex("3007020200ff020101"), 2)!)).toBe("00ff0001");
    expect(ecdsaRaw(fromHex("3007020200ff020101"), 0)).toBeUndefined();
    expect(ecdsaRaw(fromHex("0500"), 2)).toBeUndefined();
  });
});
