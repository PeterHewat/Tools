# Certs

Not built yet. Status and build order are on the [roadmap](../README.md).

Inspect X.509 certificates, chains and signing requests: paste PEM or drop a file and read every
field, with each check reported on its own line.

Name: **Certs**. Slug: `certs`. Catalog `title`: **X.509 Certificate Inspector**, shown beside the
name in the header as JWT's is. Everything runs in the page: nothing is sent anywhere, and the app
works offline once the site has been visited.

## What it reads

One input holds any number of blocks, read in order:

- PEM `CERTIFICATE`, `X509 CERTIFICATE` and `TRUSTED CERTIFICATE` (OpenSSL's trust settings after
  the certificate are ignored, and the note says so).
- PEM `PKCS7` and `CMS`: a certificates-only bundle (`.p7b`, `.p7c`) gives each certificate in it.
  Signed content, signer infos and CRLs inside it are ignored, and the note says so.
- PEM `CERTIFICATE REQUEST` and `NEW CERTIFICATE REQUEST` (PKCS #10, [RFC 2986](https://www.rfc-editor.org/rfc/rfc2986.html)).
- Base64 without armour, which is what `x5c` and many consoles give: one run of Base64 is read as
  DER and taken as a certificate, a bundle or a request by its structure.
- JSON: an array of Base64 strings, or an object with an `x5c` array (a JWK or a JWT header), gives
  each string in order.

Other PEM blocks are listed and skipped: `PUBLIC KEY` ("JWT reads public keys"), `X509 CRL`
("CRLs are not read yet") and anything unknown. A private key block (`PRIVATE KEY`,
`RSA PRIVATE KEY`, `EC PRIVATE KEY`, `ENCRYPTED PRIVATE KEY`) is never parsed; it is flagged with
"Remove private key", which deletes the block from the input, and a reminder that the key now sits
in this tab's draft until the tab closes. Text outside blocks is ignored, so a pasted
`openssl s_client -showcerts` transcript works as it is.

**Open** chooses files, and files dropped anywhere on the page are read the same way, up to 1 MiB
each: `.pem`, `.crt`, `.cer`, `.der`, `.p7b`, `.p7c`, `.csr`, `.req`. A file that is UTF-8 text is
added as text; any other file is read as DER and added as PEM, with the file name in a comment line
above it, so the input stays text and a reload shows the same thing. PKCS #12 (`.p12`, `.pfx`) is
refused: it is password-protected and holds private keys. At most 50 certificates are shown; the
note says how many more were left out.

## Screen

The header holds only the end controls: Settings (cog `.ui-menu`), the theme switch and Help (a
`.ui-dock`). The name is short, so like JWT, Codec and Digests the catalog sets
`compactHeader: false`, and `compactHome` is measured when built: the width at which "‹ Tools
Certs" with the title cut to nothing stops fitting beside the three buttons. The title is cut and
then hidden before that, as the header already does. There are no further header levels.

The page is a `.ui-workbench` of `.ui-card`s in two columns from 900px, and one column below:

- **Input** (left column; top on a phone). Its `.ui-row` has the heading, a `.ui-note` with the
  count ("3 certificates, 1 skipped") or the first error, Open, Example and Clear (bin). The editor
  is `@tools/editor` with `exact` and `lineWrapping`, as `.ui-editor.ui-data`. Each block gets an
  editor note at its first line naming it ("#1 example.com", "#3 skipped: PUBLIC KEY"), the selected
  certificate's block is highlighted, and the first unreadable block gets the editor's error
  underline at the byte that failed. On a phone the editor is at most 12 lines tall.
- **Chain** (right column). One row a certificate in input order: its number, subject common name
  (or the whole subject when there is none), issuer common name, a validity pill ("Valid", "Expires
  in 9 days", "Expired", "Not yet valid") and how it links ("signed by #2", "self-signed", "issuer
  not supplied"). Pressing a row selects it; the rest of the page shows that certificate. When the
  certificates link up but not in leaf-first order, a note says "Not in chain order: servers send
  the leaf first, then each issuer" with the order found, and **Copy in chain order**. The card
  also says the earliest expiry across the chain. Two separate chains, or certificates that link to
  nothing supplied, are shown as separate groups.
- **Checks**, for the selected certificate. Its row has two fields that belong to the input and are
  kept in the draft: **Hostname** and **Check at** (a `.ui-date` and a `.ui-clock` field, empty for
  now, in the zone chosen in Settings). Below them, an **Expected fingerprint** field. Then the
  [checks](#checks), one a line.
- **Details**, for the selected certificate, as sections that fold:
  [Subject and issuer](#details), Validity, Public key, Names, Extensions, Signature, Fingerprints
  and Structure. Each value has a copy button. Structure starts folded; the others start open.

A new tab opens empty, with a placeholder saying what may be pasted. **Example** loads the
repository's own example chain (leaf, intermediate and root made for this app, valid until 2049),
which shows every section and one failing check: the leaf's hostname is `example.test` and the
Hostname field is filled with `www.example.test`, which does not match it.

### Settings

The cog menu holds the app's preferences, kept in `tools.certs.prefs`:

| Field          | Values                          | Default    | Effect                                                 |
| -------------- | ------------------------------- | ---------- | ------------------------------------------------------ |
| `zone`         | `"utc"`, `"local"`              | `"utc"`    | Zone for dates shown and for Check at.                 |
| `fingerprints` | `"colons"`, `"hex"`, `"base64"` | `"colons"` | `AB:CD:…` upper case, plain lower-case hex, or Base64. |

Each field is read on its own, with its default for anything missing or unknown, so a later field
never makes old settings unreadable.

## Checks

Each check is its own line, with a state written as a word as well as a colour (**Pass**,
**Warning**, **Fail**, **Not checked**) and one sentence. No line sums the others up; a passing
check says nothing about the rest.

- **Parsed**: "X.509 v3 certificate" or "PKCS #10 request", or where reading failed and why. A
  block that fails shows only this line.
- **Encoding**: a Warning for each departure from DER that leaves the meaning clear: a negative
  serial, a serial longer than 20 octets, an INTEGER with a needless leading byte, a BOOLEAN that
  is not `FF` for true, bytes after the certificate's own (fingerprints cover only the
  certificate's bytes, and the line says so), a version 1 certificate with extensions. Lengths that
  run past the end, indefinite lengths and tags that cannot be read fail Parsed instead.
- **Validity period**: at now or at Check at: "Valid until 2027-03-01 12:00:00 UTC (84 days)",
  "Expired 2026-11-30 (8 days ago)", "Not valid until …". A Warning when it ends within 30 days.
- **Hostname**, when one is typed: see [Hostname matching](#hostname-matching).
- **Signature**: verified with Web Crypto against the issuer's public key when the issuer is in the
  input, or against its own key when subject and issuer match: "Signed by #2 (R11)", "Self-signed:
  signature verified with its own key", "Fail: the signature does not match #2's key". Not checked
  when the issuer is not supplied, or for an algorithm the browser cannot verify ("MD5 is not
  supported", "Ed448 is not supported by this browser"). A SHA-1 signature that verifies is a
  Warning: "SHA-1 signature: browsers no longer accept it".
- **Issuer may sign certificates**: when the issuer is supplied, its basic constraints say it is a
  CA, its key usage (when present) includes certificate signing, and its path length allows the
  certificates below it. Otherwise Fail, naming which.
- **Critical extensions**: Fail naming any critical extension Certs does not recognise, since
  software that does not know it must reject the certificate.
- **Expected fingerprint**, when one is typed: compared with the SHA-256 and SHA-1 fingerprints and
  the SPKI SHA-256 of every certificate, ignoring case, spaces and colons, and accepting hex or
  Base64. "Matches the SHA-256 fingerprint of #1", or "Matches no certificate here".
- **Trust**: always Not checked: "Certs has no root store. A root in the input is not trusted
  because it is there."
- **Revocation**: always Not checked: "Needs the network", with the certificate's OCSP and CRL
  addresses listed to copy.

A request gets Parsed, Encoding, Signature (its own signature, with its own key: "The requester
holds the private key. The request's names are not verified by anyone."), Critical extensions and
Expected fingerprint.

### Hostname matching

Hostnames follow [RFC 9525](https://www.rfc-editor.org/rfc/rfc9525.html), as browsers do. The typed
name is lower-cased, a trailing dot dropped, and an internationalised name turned into its
`xn--` form with the browser's own URL parser (`new URL("http://" + name).hostname`), so no
punycode encoder ships. It is matched against DNS names in the subject alternative names, ignoring
case. A wildcard is allowed only as the whole leftmost label, `*.example.com`, and stands for
exactly one label: it matches `www.example.com`, not `example.com` or `a.b.example.com`. A
wildcard elsewhere, such as `w*.example.com`, never matches, and the line says why. An IP address
(IPv4, or IPv6 in any written form) is matched against IP address names only, compared as bytes.
The common name is not used: a certificate without subject alternative names fails with "No
subject alternative names; browsers ignore the common name". There is no public suffix list, so a
wildcard such as `*.co.uk` is reported as it reads, not refused.

## Details

- **Subject and issuer**: the one-line [RFC 4514](https://www.rfc-editor.org/rfc/rfc4514.html)
  form, then a table of attributes in their order, with short names (CN, O, OU, C, ST, L, E, DC,
  serialNumber, …) and the dotted OID for anything unknown. A multi-valued RDN is joined with `+`.
  UTF8String, PrintableString, IA5String, BMPString and UniversalString are decoded; a
  TeletexString is read as Latin-1 and noted as such.
- **Version and serial**: the serial in colon hex and in decimal; a negative serial shows its sign.
- **Validity**: Not before and Not after, as `YYYY-MM-DD HH:MM:SS` in the zone chosen in Settings
  with the zone after it, the encoding (UTCTime or GeneralizedTime; UTCTime years 50 to 99 are
  19xx), the lifetime in days, and **Time**, which opens the Time app on both instants.
- **Public key**: the algorithm and size: RSA bits and exponent, the EC curve (P-256, P-384,
  P-521, and others such as secp256k1 or brainpool by name, which Web Crypto cannot verify),
  Ed25519, Ed448, RSA-PSS with its parameters. Then the SPKI SHA-256 in Base64 (the form
  `pin-sha256` uses) and **Copy public key**, a `PUBLIC KEY` PEM that JWT's key field reads.
- **Names**: the subject alternative names, by kind: DNS (an `xn--` label also shows its Unicode
  form, decoded by a small RFC 3492 decoder), IP address, email, URI, directory name, and other
  names by OID with their value in hex (a Microsoft UPN is decoded).
- **Extensions**, each with its OID, whether it is critical, and its meaning decoded: basic
  constraints, key usage, extended key usage (names for server and client auth, code signing,
  email, time stamping, OCSP signing and the rest), subject and authority key identifiers,
  CRL distribution points, authority information access (OCSP and CA issuers), certificate
  policies (with the CA/Browser Forum DV, OV, IV and EV OIDs named), name constraints, policy
  constraints, inhibit any policy, issuer alternative names, TLS feature (must-staple), the
  precertificate poison, and the embedded SCT list as a count with each log ID and timestamp (log
  names would need a maintained list). An extension Certs does not know shows its value as an
  ASN.1 outline and hex. Addresses in extensions are text with a copy button, not links, so
  nothing reaches a CA's server by a stray click.
- **Signature**: the algorithm by name and OID, with its parameters, and the value in hex.
- **Fingerprints**: SHA-256 and SHA-1 of the DER, in the format chosen in Settings. SHA-1 is
  marked legacy, as in Digests, and shown because Windows and many consoles still name
  certificates by it.
- **Structure**: the whole DER as a tree that folds, one node a line: offset, tag, length and a
  short reading of the value.

Each certificate also has **Copy PEM**, **Download** (`.pem` or `.der`, with `downloadBlob`) and
**Codec**, which opens Codec on its DER as Base64. The Chain card has **Copy all** (PEM, input
order).

## Stored and not stored

- The tab's draft (`tools.certs.draft`, version 1, `readDraft` / `writeDraft`): `input` (the
  editor's text), `hostname`, `atDate`, `atTime`, `expected` and `selected` (the certificate's
  number). It is written as typing pauses (`debounce`) and as the page is left, and stays with the
  tab until it closes. An input over the 2 MB draft limit is not kept, and the page says so. While
  the app is unreleased, a draft that cannot be read is left alone and the page says to clear its
  session storage, as `readDraft` already does.
- Settings, in `tools.certs.prefs`, read field by field.
- Nothing else. Files are read once and their contents put in the input. No certificate is sent,
  fetched or logged, and no address in a certificate is ever requested.

## Hand-offs

- **JWT → Certs**: when a token's header has `x5c`, JWT shows a **Certs** link that writes Certs'
  draft for the tab with the chain as PEM blocks and the other fields empty, and follows it. This
  is a change to JWT, made with Certs.
- **Certs → Time**: Time opens on `#1 notBefore: 1760264100` and `#1 notAfter: …` lines for every
  certificate, in Unix seconds, by writing Time's draft (`{ view: "convert", input, unit: "s" }`),
  as JWT does.
- **Certs → Codec**: Codec opens on the selected certificate's DER (`{ source: "base64", value }`),
  as Digests does.
- **Certs → JWT** is by copying: Copy public key gives the PEM JWT's public-key field reads. Writing
  JWT's draft would replace the token in it.
- There is no link to Digests: Certs shows the fingerprints itself, and Digests hashes text or a
  chosen file, not the DER inside a PEM.

## Errors

A block that cannot be read gives one sentence, its number and lines, and where in the bytes it
failed: "#2 (lines 31–58): not Base64 at line 40", "#2: length at byte 812 runs past the end
(1,204 bytes)", "#2: not a certificate: expected a SEQUENCE of three at byte 0". The blocks around
it are still read and shown. Web Crypto needs a secure context (HTTPS or localhost); without it,
every Signature check is Not checked with that reason, and fingerprints are not shown.

## Accessibility

The chain rows are buttons, the selected one `aria-current`. Each check's state is a word, not a
colour alone. The input's `.ui-note` is a polite live region, so the count and errors are heard.
Copy buttons name what they copy ("Copy SHA-256 fingerprint"). The Structure tree is a list of
`<details>`, usable by keyboard. Everything else is standard `@tools/ui` controls.

## Code

Parsing is plain functions over bytes in `apps/certs/src/lib/`, with tests, as the SVG app's
codecs are:

- `der.ts`: a strict DER reader, about 300 lines: tag, length and value with offsets, INTEGER
  (any length, as `bigint` and hex), OBJECT IDENTIFIER, BIT STRING, BOOLEAN, the string types and
  both time types; collects Encoding warnings rather than throwing where the meaning is clear.
- `oids.ts`: OID names, one table.
- `input.ts`: splits the text into blocks (PEM, bare Base64, JSON `x5c`) with their offsets, and
  turns a DER file into PEM. Uses `fromBase64` and `toBase64` from `@tools/bytes`.
- `x509.ts`: `parseCertificate` and `parseRequest`, from DER to a plain model; `pkcs7.ts` takes
  the certificates out of a bundle.
- `names.ts`: Name to RFC 4514 and to attributes; `extensions.ts`: a decoder per OID.
- `hostname.ts`: matching and the punycode decoder.
- `chain.ts`: links certificates by name (DER-equal, then compared case-insensitively with spaces
  collapsed) and by key identifiers, orders them, and finds groups.
- `verify.ts`: maps signature algorithms to Web Crypto (`RSASSA-PKCS1-v1_5`, `RSA-PSS` with its
  hash and salt length, `ECDSA` with the DER signature turned into the fixed-length `r‖s` Web Crypto
  wants, `Ed25519`), imports the issuer's SPKI and verifies. Uses `webCrypto` and `digest` from
  `@tools/bytes`.
- `checks.ts`: the labelled checks from the model, `now`, the hostname and the expected
  fingerprint; `now` is passed in, so tests do not depend on the clock.
- `render.ts` builds the cards; `main.ts` wires the editor, fields, draft, prefs and hand-offs.

Nothing moves to `packages/` at first. `der.ts` moves to a `packages/der` when a second app reads
DER: JWT's `describeKey` finds key types by searching the hex for OIDs, and would read the
structure instead.

Tests use committed fixtures in `apps/certs/src/lib/fixtures/`: the example chain (RSA root,
ECDSA P-384 intermediate, Ed25519 leaf), an RSA-PSS certificate, a SHA-1 and an MD5 signed
certificate, a v1 certificate, one with a negative serial, a wildcard and IDN SAN certificate, an
IP-only certificate, one with an unknown critical extension, a UTCTime 1999 and a GeneralizedTime
2050 certificate, a `.p7b` bundle, a CSR with requested SANs, and a public real chain (ISRG Root X1
and a Let's Encrypt intermediate) checked against their published fingerprints. Each fixture's
`openssl` command is kept in a comment in the test that uses it. Truncated, padded and bit-flipped
copies are made in the tests. Signature tests run under Bun's Web Crypto; one browser test opens
the example and checks the page.

**Budget**: the editor is most of it, as in Codec and Digests (135 KiB). The parsers and DOM add
an estimated 15 to 20 KiB gzipped, so `jsBudget` is expected near 150 KiB entry and total, set
from what the first build measures.

## Scope

Certs reads and checks what is supplied. It does not build a trust decision: no root store, no
policy processing, no name-constraint enforcement down a chain, no Certificate Transparency log
lookups. It does not generate keys or requests, issue or sign certificates, read private keys or
PKCS #12, or fetch anything.

## Decisions

- **Own DER reader, no dependency.** A library such as asn1js and pkijs would need an ADR under
  [ADR 001](../adr/001-static-apps-no-framework.md) and would weigh several times what certificates
  need, which is a few hundred lines of plain reading.
- **Lenient where unambiguous, with warnings.** Real certificates carry negative serials and other
  small DER faults; refusing them would make the inspector useless on the certificates people
  bring. Anything that changes what the bytes mean still fails.
- **Signature verification in the first release.** It is what turns "#2 looks like the issuer"
  into "#2 signed this", and Web Crypto does it with no code beyond the algorithm map.
- **Requests in the first release.** They need only the name, key, extension and signature code
  certificates already use, and checking a request before submitting it is a common job.
- **Checks are separate lines; Trust and Revocation always say Not checked.** A single "valid"
  badge would claim more than a page without a root store or network can know.
- **No revocation in the first release.** Every path needs the network, or a manual step with
  imported data; [the roadmap](../README.md) and ADR 001 keep the app static, and a relay is a
  separate decision.
- **Hostnames by RFC 9525; common name ignored.** That is what browsers do, so a pass here means
  a browser would accept the name.
- **Dates in UTC by default.** Certificates store UTC, and comparing with server logs and other
  tools is easier in it; the device's zone is a setting.
- **The input is the editor, and files become PEM text in it.** One source for everything shown,
  kept in the draft, and a reload shows the same result.
- **Addresses are text, not links.** Opening an OCSP or CA issuers address tells the CA who is
  looking, which should be a choice.

## Later

- Revocation from imported data: a ready-to-copy `openssl ocsp` command, then reading the OCSP
  response or CRL it gives, checking its signature, signer, certificate identifier and freshness.
  OCSP's good is a revocation status, not validity ([RFC 6960](https://www.rfc-editor.org/rfc/rfc6960.html));
  Let's Encrypt has published only CRLs since
  [August 2025](https://letsencrypt.org/2025/08/06/ocsp-service-has-reached-end-of-life).
- Online revocation checks. A browser can fetch a responder or CRL directly only where it allows
  cross-origin requests over HTTPS ([CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors),
  [mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content)).
  A relay operated by Tools would need its own decision: restricted to these requests, no private
  networks, bounded sizes and timeouts, explicit action only, never a general URL proxy.
- Reading CRLs, and `PUBLIC KEY` blocks on their own.
- Compare two certificates field by field, perhaps through Diff.
- Name constraints and policies checked down a chain.
- Log names for SCTs, from a list kept in the repository.
