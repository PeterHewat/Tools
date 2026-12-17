# Certs

Inspect X.509 certificates, chains and signing requests: paste PEM or drop a file and read every
field, with each check reported on its own line.

Name: **Certs**. Slug: `certs`. Catalog entry: `title` **X.509 Certificate Inspector**, shown beside
the name in the header as JWT's is; an `icon` path on the 24 × 24 grid; tags `x509`, `certificate`,
`tls`, `pem`, `csr` and `developer`; `art: true`, with its `public/art.svg`; `status: "stable"`;
`listed: true`; `compactHeader: false`; `compactHome: 421`, measured on the built app (see
[Screen](#screen)); and `jsBudget` measured too (see [Code](#code)). Everything runs in the
page: nothing is sent anywhere, and the app works offline once the site has been visited.

## What it reads

One input holds any number of blocks, read in order:

- PEM `CERTIFICATE` and `X509 CERTIFICATE`.
- PEM `CERTIFICATE REQUEST` and `NEW CERTIFICATE REQUEST` (PKCS #10, [RFC 2986](https://www.rfc-editor.org/rfc/rfc2986.html)).
- Base64 without armour, which is what `x5c` and many consoles give. It is read only when the
  input has no PEM armour and is not JSON, and only a run that decodes to a complete DER SEQUENCE
  counts; it is taken as a certificate or a request by its structure. So a transcript's hex
  Session-ID or other stray text never makes a false block.
- JSON: an array of Base64 strings, an object with an `x5c` array (a JWK or a JWT header), or a JWK
  Set (`{ "keys": [ { "x5c": [...] } ] }`), gives each string in order.
- PKCS #7 and CMS bundles ([RFC 5652](https://www.rfc-editor.org/rfc/rfc5652) SignedData): PEM
  `PKCS7` and `CMS`, bare Base64, or a `.p7b` / `.p7c` file (`lib/pkcs7.ts`). A bundle is one
  block in the input and one entry for each certificate it carries, numbered on from the blocks
  before it; the editor names it once, "#2–#4 PKCS7: 3 certificates". Signed content, signer infos,
  CRLs and other kinds of certificate are not read, and the note says which were there ("(signed
  content, 1 signer info ignored)"); nothing in the bundle is verified. Other PKCS #7 content
  types, such as enveloped data, are skipped with that reason ("a PKCS #7 enveloped data holds no
  certificates to read"), and a bundle with no certificates is skipped too.
- OpenSSL's `TRUSTED CERTIFICATE`: the certificate at its start, with the trust settings OpenSSL
  keeps after it ignored and noted.

Other PEM blocks are listed and skipped: `PUBLIC KEY` ("JWT reads public keys"), `X509 CRL`
("CRLs are not read yet") and anything unknown. A block whose label holds
`PRIVATE KEY` (`PRIVATE KEY`, `RSA PRIVATE KEY`, `ENCRYPTED PRIVATE KEY`, `PGP PRIVATE KEY BLOCK`,
…) is never parsed. It is flagged with "Not kept in this tab while it holds a private key" and
**Remove private key**, which deletes the block from the input: while such a block is in the
input, the input is not written to the draft. Text outside blocks is ignored, so a pasted
`openssl s_client -showcerts` transcript works as it is.

**Open** chooses files, and files dropped anywhere on the page are read the same way, up to 1 MiB
each: `.pem`, `.crt`, `.cer`, `.der`, `.csr`, `.req`, `.p7b`, `.p7c`. A file that is UTF-8 text is
added as text. Any other file is read as DER and, when its structure is a certificate, a request or
a PKCS #7 bundle, added as PEM under the label that structure takes (`CERTIFICATE`,
`CERTIFICATE REQUEST` or `PKCS7`), with the file name
in a comment line above it, so the input stays text and a reload shows the same thing. PKCS #12 is
refused, by extension (`.p12`, `.pfx`) and by structure (a SEQUENCE starting with INTEGER 3 then a
ContentInfo): it is password-protected and holds private keys.

Up to 200 certificates are shown, enough for a CA bundle (about 150); the note says how many more
were left out. Signatures are verified only between candidate issuer pairs (see
[Chain](#screen)), not every certificate against every other.

## Screen

The header holds only the end controls: Settings (cog `.ui-menu`), the theme switch and Help (a
`.ui-dock`). The name is short, so like JWT, Codec and Digests the catalog sets
`compactHeader: false`, and `compactHome` is measured on the built app as theirs are: the width at
which "‹ Tools Certs" and the title in full stop fitting beside the three buttons, 421px. Below
that "Tools" is dropped and the title is cut short, never hidden; the header fits whole down to
240px with DejaVu Sans, the font `system-ui` falls back to on the CI runner and wider than most
desktop fonts. There are no further header levels.

The page is a `.ui-workbench` of `.ui-card`s in two columns from 1000px, and one column below. Beside the results, the input is never
narrower than a 64-character PEM line, so those lines never wrap there; a longer one (Base64
pasted on one line) still wraps:

- **Input** (left column; top on a phone). Its `.ui-row` has the heading, a `.ui-note` with the
  count ("3 certificates, 1 skipped") or the first error, Open, Example and Clear (bin). The editor
  is `@tools/editor` with `exact` and `lineWrapping`, as `.ui-editor.ui-data`. Each block gets an
  editor note at its first line naming it ("#1 example.com", "#3 skipped: PUBLIC KEY"), and the
  selected certificate's block is highlighted. In the first unreadable block, the byte that failed
  is mapped back to the Base64 character holding it (counting the block's non-whitespace
  characters, four for every three bytes), and that character gets the editor's error underline.
  On a phone the editor is at most 12 lines tall.
- **Chain** (right column). One row a certificate in input order: its number, subject common name
  (or the whole subject when there is none), issuer common name, a validity pill ("Valid", "Expires
  in 9 days", "Expired", "Not yet valid") and how it links: "signed by #2", "signed by #2 and #4",
  "self-signed", "self-signed end-entity certificate", "self-issued; not signed by its own key" or
  "issuer not supplied". Candidate issuers are found by key identifiers and names; only a verified
  signature earns "signed by", and a certificate lists every supplied issuer whose signature
  verifies. Without Web Crypto, links are "issuer #2, by name only". Groups are the connected sets
  of linked certificates, shown apart, each with its earliest expiry. When a group is a simple
  path that is not in leaf-first order, a note says "Not in chain order: servers send the leaf
  first, then each issuer" with the order found, and **Copy in chain order**; a group that forks
  gets neither. Requests are rows too, in a group of their own, "Requests", and so are blocks that
  could not be read, in "Not read". Pressing a row selects it; the rest of the page shows that
  certificate or request, and the editor highlights its block.
- **Checks**, for the selected certificate. Its row has two fields that belong to the input and are
  kept in the draft: **Hostname** and **Check at** (a `.ui-date` and a `.ui-clock` field showing
  no seconds, though seconds typed are used; empty for now, in the zone chosen in Settings; a date alone is its midnight, a time
  alone is today's). In local time, a Check at that falls in
  a clock change resolves to its earlier instant, and the Validity period line says so. Below
  them, an **Expected fingerprint** field. Then the [checks](#checks), one a line.
- **Details**, for the selected certificate, as sections that fold, all open at first:
  [Subject and issuer](#details), Validity, Public key, Names, Extensions, Signature and
  Fingerprints. Each value has a copy button. The card's `.ui-row` holds **Copy PEM**,
  **Download** and **Codec**.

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
  is not `FF` for true, a DEFAULT value encoded anyway (`critical FALSE`, an explicit `version`
  v1), a length in a longer form than it needs, GeneralizedTime for a year before 2050, UTCTime
  without seconds (read as :00), bytes after the certificate's own (fingerprints cover only the
  certificate's bytes, and the line says so), a version 1 certificate with extensions, an
  extension Certs decodes whose value cannot be read (its Details say why). With none, the line is
  a Pass, "Strict DER". Lengths that
  run past the end, indefinite lengths, tags that cannot be read and UTCTime without `Z` fail
  Parsed instead.
- **Validity period**: at now or at Check at: "Valid until 2027-03-01 12:00:00 UTC (84 days)",
  "Expired 2026-11-30 (8 days ago)", "Not valid until …". A Warning when it ends within 30 days. A
  Not after of `99991231235959Z` reads "No defined expiration (RFC 5280 §4.1.2.5)".
- **Hostname**, when one is typed: see [Hostname matching](#hostname-matching). Not checked on a CA
  certificate: "A CA certificate is not a server's". Fail when the subject alternative names are
  there but cannot be read.
- **Signature algorithm**: the outer `signatureAlgorithm` must equal `tbsCertificate.signature`
  byte for byte ([RFC 5280 §4.1.1.2](https://www.rfc-editor.org/rfc/rfc5280.html#section-4.1.1.2)),
  else Fail: "The algorithm outside the signed part differs from the one inside it".
- **Signature**: verified with Web Crypto over the TBS bytes exactly as they arrived, never
  re-encoded, against each candidate issuer's key in the input (a Warning when none of those that
  signed has the name the certificate gives its issuer, which is how browsers link the two): "Signed by #2 (R11)", "Signed by #2
  and #4", "Fail: the signature does not match #2's key". A certificate is **self-signed** only
  when its own key verifies its signature: "Self-signed: signature verified with its own key".
  When its subject and issuer names match but its own key does not verify it, it is "Self-issued;
  not signed by its own key", and is treated as issuer not supplied: Not checked, not Fail. Not
  checked when the issuer is not supplied, or for an algorithm the browser cannot verify ("MD5 is
  not supported", "Ed448 is not supported by this browser"). A SHA-1 signature is a Warning,
  "SHA-1 signature: browsers no longer accept it", only when a different certificate's key verified
  it; a self-signed root's own signature is never warned about.
- **Issuer may sign certificates**: when the issuer is supplied and is not the certificate itself.
  Its basic constraints must say it is a CA, its key usage (when present) must include certificate
  signing, and its path length must allow the certificates below it; otherwise Fail, naming which.
  An issuer that is v1 gives a Warning, "v1 certificate: whether it is a CA cannot be stated"; a
  v3 issuer without basic constraints gives "No basic constraints: not a CA by RFC 5280". An
  issuer whose basic constraints or key usage cannot be read is named so ("#2's basic constraints
  cannot be read"): Fail when that extension is critical, else a Warning. Path
  length follows [RFC 5280 §6.1.4](https://www.rfc-editor.org/rfc/rfc5280.html#section-6.1.4) (l)
  and (m): it counts only the intermediate certificates between the issuer and the leaf in the
  linked path that are not self-issued; the leaf and self-issued certificates do not count. Not run
  when the only issuer is the certificate itself; a self-signed certificate with CA:FALSE or no
  basic constraints is described as "Self-signed end-entity certificate".
- **Critical extensions**: Fail naming any critical extension Certs does not recognise, or
  recognises but cannot read, since software that cannot process a critical extension must reject
  the certificate ([RFC 5280 §4.2](https://www.rfc-editor.org/rfc/rfc5280.html#section-4.2)).
- **Expected fingerprint**, when one is typed. Spaces and colons are removed, then the length says
  what it is: 64 or 40 characters are hex, compared ignoring case; 44 (ending in `=`), 43, 28 or
  27 characters are Base64 or Base64url, padded or not. Anything else is "Not a SHA-256 or
  SHA-1 fingerprint". It is compared with the SHA-256 and SHA-1 fingerprints and the SPKI SHA-256
  of every certificate and request in the input, so the line is the same whichever is selected:
  "Matches the SHA-256 fingerprint of #1", or "Matches no certificate here".
- **Trust**: always Not checked: "Certs has no root store. A root in the input is not trusted
  because it is there."
- **Revocation**: always Not checked: "Needs the network", with the certificate's OCSP and CRL
  addresses listed to copy.

RSA-PSS needs a step before Web Crypto, which imports only RSA keys labelled `rsaEncryption`. A key
labelled `id-RSASSA-PSS` is first checked against the signature: its own PSS parameters, when
present, must agree with the signature's, else Fail ("The key's PSS parameters do not allow this
signature"). It is then re-wrapped as `rsaEncryption` (NULL parameters) and imported. A signature
whose MGF1 hash differs from its hash is Not checked: "Web Crypto needs the MGF1 hash to equal the
hash". A trailer field other than 1 fails Parsed.

A request gets Parsed, Encoding, Signature (its own signature, with its own key: "The requester
holds the private key. The request's names are not verified by anyone."), Critical extensions and
Expected fingerprint.

### Hostname matching

The typed value is reduced to a name first: a scheme, path and port are stripped
(`https://host:443/path` gives `host`, `[2001:db8::1]:443` gives `2001:db8::1`). IPv4 dotted-quad
and IPv6 literals are recognised before anything else, by a strict parser: four decimal parts for
IPv4, with no `127.1` short forms and no octal; IPv6 in any of its standard written forms. An IP
address is matched against IP address names only, compared as bytes. Anything else is a DNS name:
lower-cased, a trailing dot dropped, and an internationalised name turned into its `xn--` form
with the browser's own URL parser (`new URL("http://" + name).hostname`), so no punycode encoder
ships. A name whose last label is digits after that, such as `127.1` or `１２７．０．０．１` in
full-width digits, is refused, and so is a `*`, which belongs in a certificate, not in the name
connected to: Hostname is Not checked and says why.

A DNS name is matched against DNS names in the subject alternative names, ignoring case, as
[RFC 9525](https://www.rfc-editor.org/rfc/rfc9525.html) defines. A wildcard is allowed only as the
whole leftmost label, `*.example.com`, and stands for exactly one label: it matches
`www.example.com`, not `example.com` or `a.b.example.com`. A wildcard elsewhere, such as
`w*.example.com`, never matches, and the line says why. The common name is not used: a certificate
without subject alternative names fails with "No subject alternative names; browsers ignore the
common name". There is no public suffix list, so a wildcard such as `*.co.uk` is reported as it
reads, not refused. A pass says the name matches as RFC 9525 defines, nothing more.

## Details

- **Subject and issuer**: the one-line form in strict [RFC 4514](https://www.rfc-editor.org/rfc/rfc4514.html):
  RDNs in reverse order, short names only for CN, L, ST, O, OU, C, STREET, DC and UID, and any other
  attribute as its dotted OID, `#` and the hex of the value's DER. A multi-valued RDN is joined
  with `+`. Then a table of attributes in their encoded order, with friendly names (CN, O,
  emailAddress, serialNumber, …) and the dotted OID for anything unknown. UTF8String,
  PrintableString, IA5String, BMPString and UniversalString are decoded; a TeletexString is read
  as Latin-1 and noted as such.
- **Version and serial**, at the top of Subject and issuer: the serial in colon hex and in decimal;
  a negative serial shows its sign.
- **Validity**: Not before and Not after, as `YYYY-MM-DD HH:MM:SS` in the zone chosen in Settings
  with the zone after it, the encoding (UTCTime or GeneralizedTime; UTCTime years 50 to 99 are
  19xx), the lifetime in days, and **Time**, which opens the Time app on the selected
  certificate's two instants. `99991231235959Z` reads "No defined expiration".
- **Public key**: the algorithm and size: RSA bits and exponent, the EC curve (P-256, P-384,
  P-521, and others such as secp256k1 or brainpool by name, which Web Crypto cannot verify),
  Ed25519, Ed448, RSA-PSS with its parameters. Then the SPKI SHA-256 in Base64 (the form
  `pin-sha256` uses) and **Copy public key**, a `PUBLIC KEY` PEM, shown for every key. JWT's key
  field reads RSA (`rsaEncryption`), P-256, P-384, P-521 and Ed25519 keys; for any other key the
  button's note says JWT cannot use it.
- **Names**: the subject alternative names, by kind: DNS (an `xn--` label also shows its Unicode
  form, decoded by a small RFC 3492 decoder), IP address, email, URI, directory name, and other
  names by OID: a value that is a string as text (so a Microsoft UPN reads as its address), any
  other value in hex.
- **Extensions**, each with its OID, whether it is critical, and its meaning decoded: basic
  constraints, key usage, extended key usage (names for server and client auth, code signing,
  email, time stamping, OCSP signing and the rest), subject and authority key identifiers,
  CRL distribution points, authority information access (OCSP and CA issuers), certificate
  policies (with the CA/Browser Forum DV, OV, IV and EV OIDs named), name constraints, policy
  constraints, inhibit any policy, issuer alternative names, TLS feature (must-staple), the
  precertificate poison, and the embedded SCT list as a known extension, "Embedded SCT list, N
  bytes". An extension Certs does not know shows its value as an ASN.1 outline and hex. Addresses
  in extensions are text with a copy button, not links, so nothing reaches a CA's server by a
  stray click.
- **Signature**: the algorithm by name and OID, with its parameters, and the value in hex.
- **Fingerprints**: SHA-256 and SHA-1 of the DER, in the format chosen in Settings. SHA-1 is
  marked legacy, as in Digests, and shown because Windows and many consoles still name
  certificates by it.

A request's Details are Subject, Public key, Names (from its `extensionRequest` attribute,
1.2.840.113549.1.9.14), Extensions, Attributes (a `challengePassword`, 1.2.840.113549.1.9.7, is
shown as "present, not shown"), Signature and Fingerprints.

**Copy PEM** copies the selected certificate or request. **Download** is one button opening a small
`.ui-menu`: PEM (`.pem`) or DER (`.der`), saved with `downloadBlob`. **Codec** opens Codec on its
DER as Base64. The Chain card has **Copy all** (PEM, input order).

## Stored and not stored

- The tab's draft (`tools.certs.draft`, version 1, `readDraft` / `writeDraft`): `input` (the
  editor's text), `hostname`, `atDate`, `atTime`, `expected` and `selected` (the certificate's
  number). It is written as typing pauses (`debounce`) and as the page is left, and stays with the
  tab until it closes. It is not written while the input holds a private key block. An input over
  the 2 MB draft limit is not kept, and the page says so. A draft that cannot be read is left
  alone, as `readDraft` does for every app, and the page says to clear the app's session storage.
- Settings, in `tools.certs.prefs`, read field by field.
- Nothing else. Files are read once and their contents put in the input. No certificate is sent,
  fetched or logged, and no address in a certificate is ever requested.

## Hand-offs

- **Certs → Time**: Validity's **Time** button opens Time on the selected certificate's two
  instants, as `notBefore: 1760264100` and `notAfter: …` lines in Unix seconds, labels Time's
  converter reads, by writing Time's draft (`{ view: "convert", input, unit: "s" }`), as JWT does.
- **Certs → Codec**: Codec opens on the selected certificate's DER (`{ source: "base64", value }`),
  as Digests does.
- **JWT → Certs**: when a token's header has an `x5c` chain, JWT's Header card shows **Certs**,
  which writes Certs' draft for the tab with the chain as PEM `CERTIFICATE` blocks and every other
  field empty (`{ input }`), and follows the link.
- **Certs → JWT** is by copying: Copy public key gives the PEM JWT's public-key field reads. Writing
  JWT's draft would replace the token in it.
- There is no link to Digests: Certs shows the fingerprints itself, and Digests hashes text or a
  chosen file, not the DER inside a PEM.

## Errors

A block that cannot be read gives one sentence, its number and lines, and where in the bytes it
failed: "#2 (lines 31–58): not Base64 at line 40", "#2: length at byte 812 runs past the end
(1,204 bytes)", "#2: not a certificate: expected a SEQUENCE of three at byte 0". The failing byte
is underlined in the editor at the Base64 character that holds it. The blocks around it are still
read and shown. Web Crypto needs a secure context (HTTPS or localhost); without it, every Signature
check is Not checked with that reason, links are by name only, and fingerprints are not shown.

## Accessibility

The chain rows are buttons, the selected one `aria-current`. Each check's state is a word, not a
colour alone. The input's `.ui-note` is a polite live region, so the count and errors are heard.
Copy buttons name what they copy ("Copy SHA-256 fingerprint"). The Details sections are
`<details>`, usable by keyboard. Everything else is standard `@tools/ui` controls.

## Code

Parsing is plain functions over bytes in `apps/certs/src/lib/`, with tests, as the SVG app's
codecs are:

- `der.ts`: a strict DER reader, about 300 lines: tag, length and value with offsets, INTEGER
  (any length, as `bigint` and hex), OBJECT IDENTIFIER, BIT STRING, BOOLEAN, the string types and
  both time types; collects Encoding warnings rather than throwing where the meaning is clear.
- `oids.ts`: OID names, one table.
- `input.ts`: splits the text into blocks (PEM, bare Base64 when there is no armour and no JSON,
  JSON `x5c` and JWK Sets) with their offsets; maps a failing byte back to its Base64 character;
  recognises PKCS #7 and PKCS #12 by structure; opens a bundle into an entry per certificate;
  turns a DER file into PEM under the label its structure takes.
- `pkcs7.ts`: a SignedData bundle's certificates and their offsets, and a count of what else it
  holds. Uses `fromBase64` and `toBase64` from `@tools/bytes`.
- `x509.ts`: `parseCertificate` and `parseRequest`, from DER to a plain model that keeps the TBS
  bytes as they arrived.
- `names.ts`: Name to strict RFC 4514 and to attributes; `extensions.ts`: a decoder per OID, and
  an ASN.1 outline for the rest; `key.ts`: algorithm identifiers, public keys and RSA-PSS
  parameters.
- `hostname.ts`: reducing the typed value to a name, the strict IP parsers, matching, and the
  punycode decoder.
- `chain.ts`: finds candidate issuers by key identifiers and by name (DER-equal, then compared
  case-insensitively with spaces collapsed), links those whose signature verifies, finds the
  groups and whether each is a simple path, and orders it; counts path length.
- `verify.ts`: maps signature algorithms to Web Crypto (`RSASSA-PKCS1-v1_5`, `RSA-PSS` with its
  hash and salt length, re-wrapping an `id-RSASSA-PSS` key as `rsaEncryption`, `ECDSA` with the
  DER signature turned into the fixed-length `r‖s` Web Crypto wants, `Ed25519`), imports the
  issuer's SPKI and verifies. Uses `webCrypto` and `digest` from `@tools/bytes`.
- `checks.ts`: the labelled checks from the model, the instant checked at, the hostname and the
  expected fingerprint, and the fingerprints themselves; the instant is passed in, so tests do not
  depend on the clock. `time.ts`: dates in UTC or the device's zone, and Check at resolved
  through a clock change.
- `render.ts` builds the cards; `main.ts` wires the editor, fields, draft and hand-offs;
  `prefs.ts` reads and writes the settings. The cards are built with `h` and `copyButton` from
  `@tools/ui`, moved there from Time when Certs became their second user.

Nothing moves to `packages/` at first. `der.ts` moves to a `packages/der` when a second app reads
DER: JWT's `describeKey` finds key types by searching the hex for OIDs, and would read the
structure instead.

Tests use committed fixtures in `apps/certs/src/lib/fixtures/`: the example chain (RSA root,
ECDSA P-384 intermediate, Ed25519 leaf), an RSA-PSS certificate whose key is PSS-restricted
(`id-RSASSA-PSS` with parameters), one signed with PSS whose MGF1 hash differs from its hash, a
self-signed Ed25519 certificate, one with no defined expiration, a SHA-1 and an MD5 signed
certificate, a v1 certificate, one with a negative serial, a wildcard and IDN SAN certificate, an IP-only certificate, one with an
unknown critical extension, a UTCTime 1999 and a GeneralizedTime 2050 certificate, a self-issued
certificate signed by another key, a CSR with requested SANs and a challenge password, and a
public real chain (ISRG Root X1 and Let's Encrypt R12, fetched from letsencrypt.org and checked
against the crt.sh entries its certificates page links to). Each fixture's `openssl` command is
kept in a comment in the test that uses it.
Truncated, padded and bit-flipped copies are made in the tests. Besides parsing, tests cover the
PSS re-wrap (the fixture verifies; mismatched key parameters fail; an MGF1 hash that differs is Not
checked), self-signed against self-issued, path-length counting with self-issued intermediates,
the expected fingerprint by length, and hostname normalisation (schemes, ports, bracketed IPv6,
`127.1` refused as an IP). Signature tests run under Bun's Web Crypto. Browser tests
(`tests/browser/certs.spec.ts`) open the example and check the page, the draft, private keys,
files, settings, both hand-offs (Time reads the `notBefore:` and `notAfter:` lines), phone widths
and axe in both themes.

**Budget**: the editor is most of it, as in Codec and Digests (135 KiB). The parsers, checks and
page add about 17 KiB gzipped: the build measures 152.7 KiB entry and total, and `jsBudget` is set
to 158 for both.

## Scope

Certs reads and checks what is supplied. It does not build a trust decision: no root store, no
policy processing, no name-constraint enforcement down a chain, no Certificate Transparency log
lookups. It does not generate keys or requests, issue or sign certificates, read private keys or
PKCS #12, verify a PKCS #7 bundle's signatures, or fetch anything.

## Decisions

- **One column from 999px down, not 899px.** PEM wraps its Base64 at 64 characters (RFC 7468).
  In two equal columns below about 1150px the input was narrower than that, so every line broke
  in two and the text looked ragged. The input keeps room for a whole line, and when that would
  leave the results under 400px the page becomes one column instead. Reflowing the text to the
  width was not done: the editor shows the input exactly as it is.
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
- **Hostnames by RFC 9525; common name ignored.** A pass says the name matches as RFC 9525
  defines, nothing more: a browser also needs the serverAuth key usage, a trusted chain and name
  constraints met, and refuses wildcards on public suffixes.
- **Dates in UTC by default.** Certificates store UTC, and comparing with server logs and other
  tools is easier in it; the device's zone is a setting.
- **The input is the editor, and files become PEM text in it.** One source for everything shown,
  kept in the draft, and a reload shows the same result.
- **Addresses are text, not links.** Opening an OCSP or CA issuers address tells the CA who is
  looking, which should be a choice.
- **A narrow first release.** The structure tree, decoding the embedded SCT list and Microsoft UPN
  names wait. DER, X.509, PKCS #10,
  extensions, RFC 9525 matching, chains and four signature families are already one build.
- **Time opens on the selected certificate only.** Time reads a label only as a name followed by
  `:` or `=` (`apps/time/src/convert.ts`), so `#1 notBefore` is not a label; two lines for one
  certificate keep the hand-off readable.
- **RSA-PSS keys re-wrapped for Web Crypto.** Web Crypto imports only `rsaEncryption` RSA keys, so
  a PSS-restricted key is checked against the signature's parameters, then imported as
  `rsaEncryption`; an MGF1 hash Web Crypto cannot express is Not checked rather than guessed.
- **Copy public key for every key, with JWT's limits said.** JWT reads RSA, P-256, P-384, P-521
  and Ed25519 keys; the PEM is still useful elsewhere, so the button stays and its note warns.
- **Self-signed means verified by its own key.** Matching names alone make a certificate
  self-issued, which RFC 5280 treats differently; one its own key does not verify has an issuer
  that was not supplied, not a bad signature.
- **SHA-1 warned only where an issuer signed it.** Browsers do not check a trust anchor's
  self-signature, so warning on a root's own SHA-1 signature would flag what nobody relies on.
- **Issuer checks need a separate issuer.** A self-signed certificate is its own anchor; calling
  it a self-signed end-entity certificate says what it is without failing a check that does not
  apply.
- **Path length as RFC 5280 counts it.** Only non-self-issued intermediates between the issuer
  and the leaf count (§6.1.4 (l), (m)); a v1 issuer or one without basic constraints is a Warning,
  since what it may sign cannot be read from it.
- **The two signature algorithm fields must agree.** RFC 5280 §4.1.1.2 requires it, and the outer
  field is not signed; verification uses the TBS bytes as they arrived, since re-encoding could
  make a faulty certificate verify.
- **Expected fingerprints read by length.** Hex and Base64 overlap, so the length decides what was
  typed; comparing against every certificate keeps the line the same whatever is selected.
- **Bare Base64 only when nothing else is there.** Transcripts hold hex Session-IDs and other runs
  that decode as Base64; requiring no armour, no JSON and a complete DER SEQUENCE stops false
  blocks.
- **Hostnames normalised before matching.** People paste URLs and `host:port`; a strict IP parser
  runs first because `new URL` reads `127.1` and octal as IPv4. A CA certificate names no server,
  so it is not matched.
- **Chains link by verified signatures, and may fork.** Cross-signed intermediates give a
  certificate two real issuers; names and key identifiers only propose candidates, and chain order
  is offered only for a group that is a simple path.
- **Requests are rows in the Chain card.** One list selects everything the page shows; a request
  has no issuer, so it sits in its own "Requests" group, with Details of its own.
- **Strict RFC 4514 for the one-line name.** It is the form other tools parse, so only the
  standard's short names are used there; the table keeps encoded order and friendlier names.
- **More encoding warnings, fewer silent fixes.** Encoded DEFAULTs, long lengths, early
  GeneralizedTime and UTCTime without seconds are readable but not DER; UTCTime without `Z` has no
  zone, so it fails. `99991231235959Z` is RFC 5280's "no expiration", so it is named.
- **Private keys never kept.** Any label holding `PRIVATE KEY` is flagged, and while one is in
  the input the draft is not written, so a pasted key never sits in session storage.
- **DER files labelled by structure; PKCS #12 refused by structure too.** A file's extension often
  lies (`.cer` holds either encoding); the structure says what it is.
- **An unreadable draft fails closed.** `readDraft` does this for every app, so the page only says
  to clear the app's session storage.
- **Up to 200 certificates.** CA bundles hold about 150; verifying only candidate issuer pairs keeps
  that fast.
- **JWK Sets read.** A JWKS endpoint's output is the common way to meet `x5c`, and reading it costs
  one more shape in `input.ts`.
- **Check at without seconds, earlier instant in a clock change.** Validity is not decided by
  seconds, so the field shows none; seconds someone types anyway are used rather than silently
  dropped. A time a clock change makes ambiguous or skipped needs one rule, said on the line.
- **One Download button with a menu.** PEM or DER is a choice made once; Copy PEM, Download and
  Codec act on the selected certificate, so they sit in the Details card's heading row.
- **Errors underlined at the Base64 character.** DER offsets mean nothing in the editor; mapping
  four characters to three bytes puts the mark where the fault is.
- **Catalog: stable, listed, with art.** It shipped as a beta and left beta once reviewed, as the
  other developer tools are, with the header measured on the built app rather than guessed.
- **Blocks that cannot be read are rows too.** A "Not read" group in the Chain card makes the
  failing block selectable, so its Parsed line and the editor underline are one press away.
- **Version and serial sit in Subject and issuer.** They identify the certificate as the names do,
  and a section of two lines would only add a fold.
- **An extension that cannot be read is an Encoding warning.** Its bytes are kept and shown in
  hex; failing the whole certificate for one unreadable extension would hide everything else.
- **A last label of digits is not a host name.** `127.1` and `0x7f.0.0.1` are IPv4 to a browser
  but not to the strict parser, so Hostname is Not checked and says why, rather than matching a
  DNS name nobody could have meant.
- **Check at: a date alone is its midnight, a time alone is today.** Either field can be filled
  first, and the line is never left waiting for the other.
- **The validity pills follow Check at.** The rows and the Validity period line answer the same
  question at the same instant.
- **Revocation lists OCSP and CRL addresses only.** A CA issuers address fetches a certificate,
  not a status; it stays in the Extensions section.
- **Issuer checks also run on issuers found by name only.** Without Web Crypto the link is a
  guess, but what that issuer may sign can still be read from it.
- **Clear empties the input only.** Hostname, Check at and Expected fingerprint are often reused
  for the next certificate pasted.
- **Example also fills Hostname.** The one failing check (`www.example.test`) shows how a Fail
  reads without anything to type.
- **Shared DOM helpers.** `h`, `copyButton` and `press` moved from Time to `@tools/ui` when Certs
  needed them, as AGENTS.md's shared-code rule asks; Time behaves as before.
- **`compactHome` follows JWT, Codec and Digests.** The spec first set it where "‹ Tools Certs"
  stops fitting with the title cut to nothing (305px measured). The sibling developer tools drop
  "Tools" where their title stops fitting in full (JWT 376 → 389, Digests 431 → 435, Codec 467),
  and moving between them should look the same, so Certs used 466 with its Beta badge; without
  it, 45.7px narrower, 421. With three buttons its header fits whole down to 240px rather than the
  217px the other tools reach; phones start at 320px, so no further level was added, and the
  shared narrow-header test checks Certs from 240px.
- **A shape the reader does not expect is that block's error.** A SEQUENCE written as primitive, a
  missing field or nesting past 64 levels fails the one block, with the byte where DER says so,
  or "its structure cannot be read" where it does not; the blocks around it are still read. An
  extension that cannot be read says so in words, never as a script error.
- **Private keys are recognised by their PEM label.** A block whose label holds `PRIVATE KEY`
  is never read or kept. Key material in other forms (bare Base64 PKCS #8, a JWK with `d`) is not
  recognised and is kept in the tab's draft like any other text; see Later.
- **The shared editor's text has `tabindex="0"`.** The text was already focusable; axe counts
  only a tabindex, and reported the input as a scrolling region the keyboard cannot reach once the
  example chain filled it. The tab order is unchanged in every app.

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
- Structure: the whole DER as a tree that folds, one node a line (offset, tag, length and a short
  reading of the value), as a list of `<details>`.
- Decoding the embedded SCT list, which is TLS-encoded rather than ASN.1: a count with each log ID
  and timestamp, then log names from a list kept in the repository.
- Other names called by name rather than OID, such as Microsoft's UPN (1.3.6.1.4.1.311.20.2.3).
- Private keys recognised in other forms (bare Base64 PKCS #8 or PKCS #1, a JWK with `d`), so
  they too are never kept in the draft.
- Reading CRLs, and `PUBLIC KEY` blocks on their own.
- Compare two certificates field by field, perhaps through Diff.
- Name constraints and policies checked down a chain.
