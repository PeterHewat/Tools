/** The cards drawn from what was read: chain rows, check lines and the details of one item. */

import { toHex } from "@tools/bytes";
import { copyButton, h, iconSvg } from "@tools/ui";
import { linkText, type Chain, type Group } from "./lib/chain.js";
import {
  formatFingerprint,
  type Check,
  type FingerprintStyle,
  type Fingerprints,
} from "./lib/checks.js";
import { colonHex, hex } from "./lib/der.js";
import { outline, type GeneralName } from "./lib/extensions.js";
import { unicodeName } from "./lib/hostname.js";
import type { Entry, Item } from "./lib/input.js";
import { describeKey, readPssParams } from "./lib/key.js";
import { attributeLabel, commonName, nameLabel, rfc4514, type Name } from "./lib/names.js";
import { OID, oidName } from "./lib/oids.js";
import { days, formatInstant, type Zone } from "./lib/time.js";
import { algorithmLabel, type Certificate } from "./lib/x509.js";

/** Says something went wrong copying or saving, where the page shows such things. */
export type Fail = (message: string) => void;

// ---------- Chain ----------

/** "Valid", "Expires in 9 days", "Expired", "Not yet valid", at the instant checked. */
export function validityPill(cert: Certificate, at: number): { text: string; state: string } {
  if (at < cert.notBefore.ms) return { text: "Not yet valid", state: "fail" };
  if (cert.notAfter.noExpiry) return { text: "Valid", state: "pass" };
  if (at > cert.notAfter.ms) return { text: "Expired", state: "fail" };
  const left = cert.notAfter.ms - at;
  return left <= 30 * 86_400_000
    ? { text: `Expires in ${days(left)}`, state: "warning" }
    : { text: "Valid", state: "pass" };
}

export interface ChainView {
  entries: Entry[];
  chain: Chain;
  selected: number | undefined;
  at: number;
  zone: Zone;
  onSelect: (number: number) => void;
  /** Copies these entries' PEM, in this order. */
  onCopyOrder: (numbers: number[], button: HTMLElement) => void;
}

function row(entry: Entry, view: ChainView): HTMLElement {
  const item = entry.item;
  const parts: (Node | string)[] = [h("span", { class: "certs-num" }, `#${entry.number}`)];
  if (!item) {
    parts.push(
      h(
        "span",
        { class: "certs-subject" },
        entry.block.kind === "request" ? "Request" : "Certificate"
      ),
      h("span", { class: "certs-pill", "data-state": "fail" }, "Not read"),
      h("span", { class: "certs-link" }, entry.error?.replace(/^#\d+( \([^)]*\))?: /, "") ?? "")
    );
  } else if (item.kind === "request") {
    parts.push(
      h("span", { class: "certs-subject" }, nameLabel(item.subject)),
      h("span", { class: "certs-link" }, "signing request")
    );
  } else {
    const pill = validityPill(item, view.at);
    const links = view.chain.links.get(entry.number);
    parts.push(
      h("span", { class: "certs-subject" }, nameLabel(item.subject)),
      h(
        "span",
        { class: "certs-issuer" },
        h("span", { class: "certs-sr" }, "issued by "),
        commonName(item.issuer) ?? rfc4514(item.issuer)
      ),
      h("span", { class: "certs-pill", "data-state": pill.state }, pill.text),
      h("span", { class: "certs-link" }, links ? linkText(links, item) : "")
    );
  }
  const button = h(
    "button",
    {
      type: "button",
      class: "certs-row",
      "data-number": String(entry.number),
      "aria-current": view.selected === entry.number ? "true" : undefined,
    },
    ...parts
  );
  button.addEventListener("click", () => view.onSelect(entry.number));
  return h("li", {}, button);
}

function groupBlock(title: string, entries: Entry[], view: ChainView, group?: Group): HTMLElement {
  const lines: (Node | false)[] = [
    h("ul", { class: "certs-rows" }, ...entries.map((e) => row(e, view))),
  ];
  if (group?.order && !group.inOrder && group.members.length > 1) {
    const order = group.order;
    const copy = h(
      "button",
      { type: "button", class: "ui-btn ui-btn--small certs-action" },
      iconSvg("copy"),
      "Copy in chain order"
    );
    copy.addEventListener("click", () => view.onCopyOrder(order, copy));
    lines.push(
      h(
        "div",
        { class: "certs-order" },
        h(
          "p",
          {},
          "Not in chain order: servers send the leaf first, then each issuer. Order found: ",
          order.map((n) => "#" + n).join(", ")
        ),
        copy
      )
    );
  }
  return h("section", { class: "certs-group", "aria-label": title }, h("h3", {}, title), ...lines);
}

export function renderChain(container: HTMLElement, view: ChainView): void {
  // The rows are drawn anew; the keyboard stays on the row it was on.
  const active = document.activeElement;
  const focused =
    active instanceof HTMLElement && container.contains(active)
      ? active.closest<HTMLElement>(".certs-row")?.dataset.number
      : undefined;
  const byNumber = new Map(view.entries.map((e) => [e.number, e]));
  const blocks: HTMLElement[] = [];
  const certGroups = view.chain.groups;
  certGroups.forEach((group, i) => {
    const expiry = formatInstant(group.earliest, view.zone).slice(0, 10);
    const title =
      (certGroups.length > 1 ? `Group ${i + 1}` : "Certificates") + ` · earliest expiry ${expiry}`;
    blocks.push(
      groupBlock(
        title,
        group.members.map((n) => byNumber.get(n)!),
        view,
        group
      )
    );
  });
  const requests = view.entries.filter((e) => e.item?.kind === "request");
  if (requests.length) blocks.push(groupBlock("Requests", requests, view));
  const unread = view.entries.filter(
    (e) => !e.item && (e.block.kind === "certificate" || e.block.kind === "request")
  );
  if (unread.length) blocks.push(groupBlock("Not read", unread, view));
  container.replaceChildren(...blocks);
  if (focused)
    container.querySelector<HTMLElement>(`.certs-row[data-number="${focused}"]`)?.focus();
}

// ---------- Checks ----------

const STATE_WORD: Record<Check["state"], string> = {
  pass: "Pass",
  warning: "Warning",
  fail: "Fail",
  "not-checked": "Not checked",
};

export function renderChecks(list: HTMLElement, checks: Check[], fail: Fail): void {
  list.replaceChildren(
    ...checks.map((check) =>
      h(
        "li",
        { class: "certs-check", "data-state": check.state },
        h("span", { class: "certs-state" }, STATE_WORD[check.state]),
        h(
          "div",
          { class: "certs-check-body" },
          h("strong", {}, check.name),
          " ",
          h("span", {}, check.text),
          check.addresses?.length
            ? h(
                "ul",
                { class: "certs-addresses" },
                ...check.addresses.map((address) =>
                  h(
                    "li",
                    {},
                    h("code", {}, address),
                    copyButton(
                      `Copy ${address}`,
                      () => address,
                      () => fail("Clipboard unavailable. Select and copy the address.")
                    )
                  )
                )
              )
            : false
        )
      )
    )
  );
}

// ---------- Details ----------

interface Field {
  label: string;
  value: string;
  /** Said after the value, not copied with it. */
  note?: string;
  /** Shown as preformatted lines (an ASN.1 outline). */
  block?: boolean;
  /** What its copy button names, when the label alone is not enough ("SHA-256 fingerprint"). */
  copyName?: string;
}

function fields(list: Field[], fail: Fail): HTMLElement {
  return h(
    "dl",
    { class: "certs-values" },
    ...list.flatMap((field) => [
      h("dt", {}, field.label),
      h(
        "dd",
        {},
        h(field.block ? "pre" : "code", {}, field.value),
        field.note ? h("span", { class: "certs-value-note" }, field.note) : false,
        copyButton(
          `Copy ${field.copyName ?? field.label}`,
          () => field.value,
          () => fail("Clipboard unavailable. Select and copy the value.")
        )
      ),
    ])
  );
}

export interface DetailsView {
  entry: Entry;
  zone: Zone;
  style: FingerprintStyle;
  fingerprints?: Fingerprints;
  crypto: boolean;
  /** Section titles folded by the person, kept across selections. */
  closed: Set<string>;
  onToTime: (link: HTMLAnchorElement) => void;
  onCopyPublicKey: (button: HTMLElement) => void;
  fail: Fail;
}

function section(title: string, view: DetailsView, ...content: (Node | false)[]): HTMLElement {
  const details = h(
    "details",
    { class: "certs-section", open: !view.closed.has(title) },
    h("summary", {}, title),
    ...content
  );
  details.addEventListener("toggle", () => {
    if (details.open) view.closed.delete(title);
    else view.closed.add(title);
  });
  return details;
}

function nameTable(label: string, name: Name, fail: Fail): HTMLElement {
  const rows: Field[] = name.rdns.flatMap((rdn) =>
    rdn.map((attribute) => ({
      label: attributeLabel(attribute.oid),
      value: attribute.text ?? hex(attribute.der),
      ...(attribute.note
        ? { note: attribute.note }
        : attribute.text === undefined
          ? { note: `${attribute.kind}, as hex` }
          : {}),
    }))
  );
  return h(
    "div",
    { class: "certs-name" },
    h("h4", {}, label),
    rows.length ? fields(rows, fail) : h("p", { class: "certs-empty" }, "Empty name")
  );
}

function nameKind(name: GeneralName): string {
  switch (name.kind) {
    case "DNS":
      return "DNS";
    case "IP":
      return "IP address";
    case "email":
      return "Email";
    case "URI":
      return "URI";
    case "directory":
      return "Directory name";
    case "other":
      return `Other name ${oidName(name.oid)}`;
    default:
      return name.kind;
  }
}

function namesSection(item: Item, view: DetailsView): HTMLElement {
  const names = item.info.names;
  if (!names?.length)
    return section(
      "Names",
      view,
      h(
        "p",
        { class: "certs-empty" },
        item.kind === "request" ? "No names requested" : "No subject alternative names"
      )
    );
  return section(
    "Names",
    view,
    fields(
      names.map((name) => {
        const unicode = name.kind === "DNS" ? unicodeName(name.value) : undefined;
        return { label: nameKind(name), value: name.value, ...(unicode ? { note: unicode } : {}) };
      }),
      view.fail
    )
  );
}

function extensionsSection(item: Item, view: DetailsView): HTMLElement {
  if (!item.decoded.length)
    return section("Extensions", view, h("p", { class: "certs-empty" }, "No extensions"));
  return section(
    "Extensions",
    view,
    ...item.decoded.map((ext) =>
      h(
        "div",
        { class: "certs-extension" },
        h(
          "h4",
          {},
          ext.name === ext.oid ? "Unknown extension" : ext.name,
          h("span", { class: "certs-oid" }, ext.oid),
          ext.critical ? h("span", { class: "certs-critical" }, "critical") : false
        ),
        ext.error ? h("p", { class: "certs-error" }, `Cannot be read: ${ext.error}`) : false,
        fields(
          ext.fields.map((field) => ({
            label: field.label,
            value: field.value,
            block: field.value.includes("\n"),
            copyName: `${field.label} from ${ext.name}`,
          })),
          view.fail
        )
      )
    )
  );
}

function publicKeySection(item: Item, view: DetailsView): HTMLElement {
  const key = describeKey(item.publicKey);
  const list: Field[] = [
    { label: "Algorithm", value: key.summary },
    ...key.fields,
    ...(view.fingerprints
      ? [
          {
            label: "SPKI SHA-256",
            value: formatFingerprint(view.fingerprints.spki, "base64"),
            note: "the form pin-sha256 uses",
          },
        ]
      : []),
  ];
  const copy = h(
    "button",
    { type: "button", class: "ui-btn ui-btn--small certs-action" },
    iconSvg("copy"),
    "Copy public key"
  );
  copy.addEventListener("click", () => view.onCopyPublicKey(copy));
  return section(
    "Public key",
    view,
    fields(list, view.fail),
    h(
      "p",
      { class: "certs-buttons" },
      copy,
      key.jwt ? false : h("span", { class: "certs-value-note" }, `JWT cannot use ${key.type} keys`)
    )
  );
}

function signatureSection(item: Item, view: DetailsView): HTMLElement {
  const list: Field[] = [{ label: "Algorithm", value: algorithmLabel(item.signatureAlgorithm) }];
  if (item.signatureAlgorithm.oid === OID.rsassaPss) {
    try {
      const params = readPssParams(item.signatureAlgorithm.params, []);
      list.push(
        { label: "Hash", value: oidName(params.hash) },
        { label: "MGF1 hash", value: oidName(params.mgfHash) },
        { label: "Salt length", value: String(params.saltLength) }
      );
    } catch {
      /* Parsed already failed for it */
    }
  } else if (item.signatureAlgorithm.params && item.signatureAlgorithm.params.tag !== 5)
    list.push({
      label: "Parameters",
      value: outline(
        item.signatureAlgorithm.params.bytes.subarray(
          item.signatureAlgorithm.params.start,
          item.signatureAlgorithm.params.end
        )
      ).join("\n"),
      block: true,
    });
  list.push({ label: "Value", value: toHex(item.signature), block: true });
  return section("Signature", view, fields(list, view.fail));
}

function fingerprintsSection(view: DetailsView): HTMLElement {
  if (!view.fingerprints)
    return section(
      "Fingerprints",
      view,
      h(
        "p",
        { class: "certs-empty" },
        view.crypto ? "Computing…" : "Not shown: Web Crypto needs HTTPS or localhost"
      )
    );
  return section(
    "Fingerprints",
    view,
    fields(
      [
        {
          label: "SHA-256",
          copyName: "SHA-256 fingerprint",
          value: formatFingerprint(view.fingerprints.sha256, view.style),
        },
        {
          label: "SHA-1",
          copyName: "SHA-1 fingerprint",
          value: formatFingerprint(view.fingerprints.sha1, view.style),
          note: "Legacy: shown because Windows and many consoles name certificates by it",
        },
      ],
      view.fail
    )
  );
}

function validitySection(cert: Certificate, view: DetailsView): HTMLElement {
  const time = (label: string, t: Certificate["notBefore"]): Field => ({
    label,
    value: formatInstant(t.ms, view.zone),
    note: t.noExpiry ? `${t.kind}; no defined expiration` : t.kind,
  });
  const lifetime = cert.notAfter.noExpiry
    ? "No defined expiration"
    : days(cert.notAfter.ms - cert.notBefore.ms);
  const link = h(
    "a",
    { class: "ui-btn ui-btn--small certs-action", href: "../time/", id: "to-time" },
    iconSvg("calendar"),
    "Time"
  );
  link.addEventListener("click", (event) => {
    event.preventDefault();
    view.onToTime(link);
  });
  return section(
    "Validity",
    view,
    fields(
      [
        time("Not before", cert.notBefore),
        time("Not after", cert.notAfter),
        { label: "Lifetime", value: lifetime },
      ],
      view.fail
    ),
    h("p", { class: "certs-buttons" }, link)
  );
}

export function renderDetails(container: HTMLElement, view: DetailsView): void {
  const item = view.entry.item;
  if (!item) {
    container.replaceChildren(
      h("p", { class: "certs-empty" }, "This block could not be read: see Checks.")
    );
    return;
  }
  const parts: HTMLElement[] = [];
  if (item.kind === "certificate") {
    parts.push(
      section(
        "Subject and issuer",
        view,
        fields(
          [
            { label: "Subject", value: rfc4514(item.subject) },
            { label: "Issuer", value: rfc4514(item.issuer) },
            { label: "Version", value: `v${item.version}` },
            {
              label: "Serial (hex)",
              value: colonHex(
                new Uint8Array(item.serial.hex.match(/../g)!.map((b) => parseInt(b, 16)))
              ),
            },
            {
              label: "Serial (decimal)",
              value: item.serial.value.toString(),
              ...(item.serial.value < 0n ? { note: "negative" } : {}),
            },
          ],
          view.fail
        ),
        nameTable("Subject attributes", item.subject, view.fail),
        nameTable("Issuer attributes", item.issuer, view.fail)
      ),
      validitySection(item, view)
    );
  } else {
    parts.push(
      section(
        "Subject",
        view,
        fields(
          [
            { label: "Subject", value: rfc4514(item.subject) },
            { label: "Version", value: `v${item.version}` },
          ],
          view.fail
        ),
        nameTable("Subject attributes", item.subject, view.fail)
      )
    );
  }
  parts.push(publicKeySection(item, view), namesSection(item, view), extensionsSection(item, view));
  if (item.kind === "request")
    parts.push(
      section(
        "Attributes",
        view,
        item.attributes.length
          ? fields(
              item.attributes.map((attribute) => ({
                label: oidName(attribute.oid),
                value:
                  attribute.oid === OID.challengePassword
                    ? "present, not shown"
                    : attribute.oid === OID.extensionRequest
                      ? "the extensions above"
                      : attribute.values
                          .map((v) => outline(v.bytes.subarray(v.start, v.end)).join("\n"))
                          .join("\n"),
                block:
                  attribute.oid !== OID.challengePassword && attribute.oid !== OID.extensionRequest,
              })),
              view.fail
            )
          : h("p", { class: "certs-empty" }, "No attributes")
      )
    );
  parts.push(signatureSection(item, view), fingerprintsSection(view));
  container.replaceChildren(...parts);
}
