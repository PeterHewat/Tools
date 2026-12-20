/**
 * Fixtures were made with OpenSSL 3.5 (`ext.cnf` holds the [root], [inter], [leaf], [plain] and
 * [selfissued] extension sections; `range` is `-not_before 20250101000000Z -not_after 20491231235959Z`):
 *
 * example-chain.pem (leaf, intermediate, root):
 *   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out root.key
 *   openssl req -x509 -new -key root.key -sha256 -subj "/O=Tools Example/CN=Example Root CA" $range -set_serial 1 -config ext.cnf -extensions root -out root.pem
 *   openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out inter.key
 *   openssl req -new -key inter.key -subj "/O=Tools Example/CN=Example Intermediate CA" -out inter.csr
 *   openssl x509 -req -in inter.csr -CA root.pem -CAkey root.key -sha256 -set_serial 2 $range -extfile ext.cnf -extensions inter -out inter.pem
 *   openssl genpkey -algorithm ED25519 -out leaf.key
 *   openssl req -new -key leaf.key -subj "/O=Tools Example/CN=example.test" -out leaf.csr
 *   openssl x509 -req -in leaf.csr -CA inter.pem -CAkey inter.key -sha384 -set_serial 3 $range -extfile ext.cnf -extensions leaf -out leaf.pem
 *   cat leaf.pem inter.pem root.pem > example-chain.pem
 * negative-serial.pem:
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=negative.example.test" -set_serial -4660 $range -config ext.cnf -extensions plain -out negative-serial.pem
 * v1.pem (min.cnf has only [req] and [dn] CN=v1.example.test):
 *   openssl req -x509 -x509v1 -new -key plain.key -sha256 -config min.cnf $range -out v1.pem
 * wildcard-idn.pem:
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=*.example.test" $range -config ext.cnf -extensions plain -addext "subjectAltName=DNS:*.example.test,DNS:xn--bcher-kva.example,DNS:w*.example.org,email:hello@example.test,URI:https://example.test/" -out wildcard-idn.pem
 * ip-only.pem:
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/O=Tools Example" $range -config ext.cnf -extensions plain -addext "subjectAltName=IP:192.0.2.1,IP:2001:db8::1" -out ip-only.pem
 * unknown-critical.pem:
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=critical.example.test" $range -config ext.cnf -extensions plain -addext "1.3.6.1.4.1.55555.1=critical,ASN1:UTF8String:unknown" -out unknown-critical.pem
 * utc-1999.pem, generalized-2050.pem, no-expiry.pem:
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=1999.example.test" -not_before 19990101000000Z -not_after 19991231235959Z -config ext.cnf -extensions plain -out utc-1999.pem
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=2050.example.test" -not_before 20250101000000Z -not_after 20500101000000Z -config ext.cnf -extensions plain -out generalized-2050.pem
 *   openssl req -x509 -new -key plain.key -sha256 -subj "/CN=forever.example.test" -not_before 20250101000000Z -not_after 99991231235959Z -config ext.cnf -extensions plain -out no-expiry.pem
 * pss.pem:
 *   openssl genpkey -algorithm RSA-PSS -pkeyopt rsa_keygen_bits:2048 -pkeyopt rsa_pss_keygen_md:sha256 -pkeyopt rsa_pss_keygen_mgf1_md:sha256 -pkeyopt rsa_pss_keygen_saltlen:32 -out pss.key
 *   openssl req -x509 -new -key pss.key -sha256 -subj "/CN=PSS Example" $range -config ext.cnf -extensions root -out pss.pem
 * request.pem (ext.cnf's [req] section: CN=request.example.test, O=Tools Example, challengePassword = not-a-secret):
 *   openssl req -new -key plain.key -sha256 -config ext.cnf -addext "subjectAltName=DNS:request.example.test,DNS:www.request.example.test" -out request.pem
 * isrg-root-x1.pem and lets-encrypt-r12.pem: downloaded from https://letsencrypt.org/certs/isrgrootx1.pem
 *   and https://letsencrypt.org/certs/2024/r12.pem; their SHA-256 matches the crt.sh entries
 *   letsencrypt.org/certificates links to.
 * Bundles and trusted certificates, from those (the signer's key was thrown away):
 *   openssl crl2pkcs7 -nocrl -certfile example-chain.pem -out pkcs7-bundle.pem
 *   openssl crl2pkcs7 -nocrl -certfile example-chain.pem -outform DER -out pkcs7-bundle.p7b
 *   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout signer.key -out signer.pem -subj "/CN=Fixture signer" -days 3650
 *   printf 'hello\n' | openssl cms -sign -signer signer.pem -inkey signer.key -nodetach -outform PEM -out cms-signed.pem
 *   openssl x509 -in isrg-root-x1.pem -addtrust serverAuth -trustout -out trusted-certificate.pem
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { hex, type DerWarning } from "./der.js";
import { describeKey } from "./key.js";
import { commonName, namesMatch, rfc4514 } from "./names.js";
import { OID } from "./oids.js";
import { fixture } from "./test-fixtures.js";
import { DerError } from "./der.js";
import { parseCertificate, parseRequest, structureOf } from "./x509.js";

const cert = (name: string, index = 0) => parseCertificate(fixture(name)[index]!);
const messages = (warnings: DerWarning[]) => warnings.map((warning) => warning.message);

describe("the example chain", () => {
  const [leaf, inter, root] = fixture("example-chain").map(parseCertificate);
  test("reads every field of the leaf", () => {
    expect(leaf!.version).toBe(3);
    expect(leaf!.serial.value).toBe(3n);
    expect(rfc4514(leaf!.subject)).toBe("CN=example.test,O=Tools Example");
    expect(rfc4514(leaf!.issuer)).toBe("CN=Example Intermediate CA,O=Tools Example");
    expect(commonName(leaf!.subject)).toBe("example.test");
    expect(leaf!.notAfter.ms).toBe(Date.UTC(2049, 11, 31, 23, 59, 59));
    expect(leaf!.notAfter.kind).toBe("UTCTime");
    expect(leaf!.signatureAlgorithm.oid).toBe(OID.ecdsaSha384);
    expect(describeKey(leaf!.publicKey).summary).toBe("Ed25519");
    expect(leaf!.info.names).toEqual([{ kind: "DNS", value: "example.test" }]);
    expect(leaf!.info.basicConstraints).toEqual({ ca: false });
    expect(leaf!.info.keyUsage).toEqual(["digitalSignature"]);
    expect(leaf!.info.extKeyUsage).toEqual(["1.3.6.1.5.5.7.3.1", "1.3.6.1.5.5.7.3.2"]);
    expect(leaf!.info.ocsp).toEqual(["http://ocsp.example.test"]);
    expect(leaf!.info.caIssuers).toEqual(["http://ca.example.test/inter.cer"]);
    expect(leaf!.info.crl).toEqual(["http://crl.example.test/inter.crl"]);
    expect(hex(leaf!.info.authorityKeyId!)).toBe(hex(inter!.info.subjectKeyId!));
    expect(leaf!.warnings).toEqual([]);
    const names = leaf!.decoded.map((ext) => ext.name);
    expect(names).toContain("TLS feature");
    expect(leaf!.decoded.find((ext) => ext.name === "TLS feature")!.fields[0]!.value).toBe(
      "status_request (OCSP must-staple)"
    );
    expect(leaf!.decoded.find((ext) => ext.name === "Certificate policies")!.fields[0]!.value).toBe(
      "CA/Browser Forum Domain Validated (DV) (2.23.140.1.2.1)"
    );
  });
  test("keys and constraints of the issuers", () => {
    expect(describeKey(inter!.publicKey).summary).toBe("EC P-384");
    expect(inter!.info.basicConstraints).toEqual({ ca: true, pathLen: 0 });
    expect(describeKey(root!.publicKey).summary).toBe("RSA 2,048 bits");
    expect(describeKey(root!.publicKey).fields[1]).toEqual({ label: "Exponent", value: "65537" });
    expect(namesMatch(root!.subject, root!.issuer)).toBe(true);
    expect(namesMatch(leaf!.issuer, inter!.subject)).toBe(true);
  });
  test("keeps the signed bytes as they arrived", () => {
    const der = fixture("example-chain")[0]!;
    expect(hex(leaf!.der)).toBe(hex(der));
    expect(hex(der).includes(hex(leaf!.tbs))).toBe(true);
    expect(hex(leaf!.innerAlgorithm.der)).toBe(hex(leaf!.signatureAlgorithm.der));
  });
});

describe("unusual certificates", () => {
  test("a negative serial is read with its sign and warned about", () => {
    const negative = cert("negative-serial");
    expect(negative.serial.value).toBe(-4660n);
    expect(messages(negative.warnings)).toContain("the serial number is negative");
  });
  test("a v1 certificate", () => {
    const v1 = cert("v1");
    expect(v1.version).toBe(1);
    expect(v1.extensions).toEqual([]);
  });
  test("wildcard, IDN, email and URI names", () => {
    expect(cert("wildcard-idn").info.names).toEqual([
      { kind: "DNS", value: "*.example.test" },
      { kind: "DNS", value: "xn--bcher-kva.example" },
      { kind: "DNS", value: "w*.example.org" },
      { kind: "email", value: "hello@example.test" },
      { kind: "URI", value: "https://example.test/" },
    ]);
  });
  test("IP addresses only, and a subject without a common name", () => {
    const ip = cert("ip-only");
    expect(ip.info.names!.map((name) => name.value)).toEqual(["192.0.2.1", "2001:db8::1"]);
    expect(commonName(ip.subject)).toBeUndefined();
  });
  test("an unknown critical extension keeps an outline and its hex", () => {
    const unknown = cert("unknown-critical").decoded.find(
      (ext) => ext.oid === "1.3.6.1.4.1.55555.1"
    )!;
    expect(unknown.critical).toBe(true);
    expect(unknown.known).toBe(false);
    expect(unknown.fields[0]!.value).toBe('UTF8String "unknown"');
  });
  test("UTCTime 1999 and GeneralizedTime 2050, and no defined expiration", () => {
    expect(cert("utc-1999").notAfter.ms).toBe(Date.UTC(1999, 11, 31, 23, 59, 59));
    const late = cert("generalized-2050");
    expect(late.notAfter.kind).toBe("GeneralizedTime");
    expect(late.warnings).toEqual([]);
    expect(cert("no-expiry").notAfter.noExpiry).toBe(true);
  });
  test("an RSA-PSS key restricted by its parameters", () => {
    const key = describeKey(cert("pss").publicKey);
    expect(key.type).toBe("RSA-PSS");
    expect(key.pss).toEqual({ hash: OID.sha256, mgfHash: OID.sha256, saltLength: 32 });
    expect(key.jwt).toBe(false);
  });
  test("a real chain: ISRG Root X1 and Let's Encrypt R12", () => {
    const [root] = fixture("isrg-root-x1");
    const [r12] = fixture("lets-encrypt-r12");
    expect(createHash("sha256").update(root!).digest("hex")).toBe(
      "96bcec06264976f37460779acf28c5a7cfe8a3c0aae11a8ffcee05c0bddf08c6"
    );
    expect(createHash("sha256").update(r12!).digest("hex")).toBe(
      "131fce7784016899a5a00203a9efc80f18ebbd75580717edc1553580930836ec"
    );
    const parsedRoot = parseCertificate(root!);
    const parsedR12 = parseCertificate(r12!);
    expect(rfc4514(parsedRoot.subject)).toBe(
      "CN=ISRG Root X1,O=Internet Security Research Group,C=US"
    );
    expect(describeKey(parsedRoot.publicKey).summary).toBe("RSA 4,096 bits");
    expect(commonName(parsedR12.subject)).toBe("R12");
    expect(namesMatch(parsedR12.issuer, parsedRoot.subject)).toBe(true);
    expect(parsedR12.info.basicConstraints).toEqual({ ca: true, pathLen: 0 });
  });
});

describe("requests", () => {
  test("reads the subject, key, requested names and challenge password", () => {
    const request = parseRequest(fixture("request")[0]!);
    expect(rfc4514(request.subject)).toBe("O=Tools Example,CN=request.example.test");
    expect(request.info.names!.map((name) => name.value)).toEqual([
      "request.example.test",
      "www.request.example.test",
    ]);
    expect(request.attributes.map((attribute) => attribute.oid)).toContain(OID.challengePassword);
  });
});

describe("structure and faults", () => {
  test("tells certificates from requests by structure", () => {
    expect(structureOf(fixture("v1")[0]!)).toBe("certificate");
    expect(structureOf(fixture("request")[0]!)).toBe("request");
    expect(structureOf(new Uint8Array([1, 2, 3]))).toBe("unknown");
  });
  test("truncated, padded and bit-flipped copies", () => {
    const der = fixture("example-chain")[0]!;
    const truncated = der.slice(0, der.length - 10);
    expect(() => parseCertificate(truncated)).toThrow(DerError);
    try {
      parseCertificate(truncated);
    } catch (error) {
      expect((error as DerError).message).toMatch(/^length at byte \d+ runs past the end/);
    }
    const padded = new Uint8Array([...der, 0, 0, 0]);
    const parsed = parseCertificate(padded);
    expect(parsed.der.length).toBe(der.length);
    expect(messages(parsed.warnings)).toContain(
      "3 bytes after the certificate's own; fingerprints cover only the certificate's bytes"
    );
    // Flipping bits of every byte in turn (the constructed bit among them) either reads or fails
    // with a DerError, never anything else.
    for (const mask of [0x01, 0x20, 0x41, 0x80, 0xff])
      for (let i = 0; i < der.length; i++) {
        const flipped = der.slice();
        flipped[i]! ^= mask;
        try {
          parseCertificate(flipped);
        } catch (error) {
          if (!(error instanceof DerError))
            throw new Error(`mask ${mask} byte ${i}: ${error}`, { cause: error });
        }
      }
    expect(() => parseCertificate(new Uint8Array([0x30, 0x00]))).toThrow(
      "not a certificate: expected a SEQUENCE of three at byte 0"
    );
  });
});
