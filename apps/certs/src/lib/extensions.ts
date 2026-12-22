/** Certificate extensions: the list, one decoder per OID, and what checks and chains need from them. */

import { formatCount } from "@tools/ui";
import {
  DerError,
  TAG,
  colonHex,
  expect,
  hex,
  isStringTag,
  parseDer,
  readBitString,
  readBoolean,
  readInteger,
  readOid,
  readString,
  smallInteger,
  tagName,
  valueOf,
  type DerNode,
  type DerWarning,
  kids,
} from "./der.js";
import { parseName, rfc4514 } from "./names.js";
import { OID, knownOid, oidName } from "./oids.js";

export interface Extension {
  oid: string;
  critical: boolean;
  /** The extnValue OCTET STRING's contents: the extension's own DER. */
  value: Uint8Array;
  /** Offset of the extension in the certificate or request. */
  at: number;
}

/** Extensions ::= SEQUENCE OF Extension; warns on `critical FALSE` encoded. */
export function readExtensionList(node: DerNode, warnings: DerWarning[]): Extension[] {
  expect(node, TAG.SEQUENCE, "extensions (SEQUENCE)", node.start);
  return kids(node).map((ext) => {
    expect(ext, TAG.SEQUENCE, "an extension (SEQUENCE)", ext.start);
    const parts = kids(ext);
    if (parts.length < 2 || parts.length > 3)
      throw new DerError(`extension at byte ${formatCount(ext.start)} cannot be read`, ext.start);
    const oid = readOid(parts[0]!);
    let critical = false;
    if (parts.length === 3) {
      critical = readBoolean(parts[1]!, warnings);
      if (!critical)
        warnings.push({
          at: parts[1]!.start,
          message: `critical FALSE encoded at byte ${formatCount(parts[1]!.start)}, though it is the default`,
        });
    }
    const value = expect(
      parts[parts.length - 1],
      TAG.OCTET_STRING,
      "an extension value (OCTET STRING)",
      ext.start
    );
    return { oid, critical, value: valueOf(value), at: ext.start };
  });
}

export type GeneralName =
  | { kind: "DNS" | "email" | "URI" | "registeredID" | "directory"; value: string }
  | { kind: "IP"; value: string; bytes: Uint8Array }
  | { kind: "other"; value: string; oid: string }
  | { kind: "x400" | "ediParty"; value: string };

/** An implicitly tagged node read as the universal type it stands for. */
const as = (node: DerNode, tag: number): DerNode => ({ ...node, cls: 0, tag });

export function formatIp(bytes: Uint8Array): string {
  if (bytes.length === 4) return bytes.join(".");
  if (bytes.length !== 16) return hex(bytes);
  const groups = Array.from({ length: 8 }, (_, i) => (bytes[2 * i]! << 8) | bytes[2 * i + 1]!);
  // RFC 5952: the longest run of two or more zero groups becomes "::".
  let best = -1,
    bestLength = 1;
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLength) [best, bestLength] = [i, j - i];
    i = j;
  }
  const text = groups.map((g) => g.toString(16));
  if (best < 0) return text.join(":");
  return text.slice(0, best).join(":") + "::" + text.slice(best + bestLength).join(":");
}

/** One GeneralName (RFC 5280 §4.2.1.6). */
export function readGeneralName(node: DerNode, warnings: DerWarning[]): GeneralName {
  if (node.cls !== 2)
    throw new DerError(`expected a general name at byte ${formatCount(node.start)}`, node.start);
  const ascii = () => String.fromCharCode(...valueOf(node));
  switch (node.tag) {
    case 0: {
      const [type, value] = node.children ?? [];
      if (!type || !value)
        throw new DerError(
          `other name at byte ${formatCount(node.start)} cannot be read`,
          node.start
        );
      const inner = value.children?.[0];
      return {
        kind: "other",
        oid: readOid(type),
        value: inner && isStringTag(inner) ? readString(inner).text : hex(valueOf(value)),
      };
    }
    case 1:
      return { kind: "email", value: ascii() };
    case 2:
      return { kind: "DNS", value: ascii() };
    case 3:
      return { kind: "x400", value: hex(valueOf(node)) };
    case 4: {
      const name = node.children?.[0];
      if (!name)
        throw new DerError(
          `directory name at byte ${formatCount(node.start)} cannot be read`,
          node.start
        );
      return { kind: "directory", value: rfc4514(parseName(name)) };
    }
    case 5:
      return { kind: "ediParty", value: hex(valueOf(node)) };
    case 6:
      return { kind: "URI", value: ascii() };
    case 7: {
      const bytes = valueOf(node);
      if (bytes.length === 8 || bytes.length === 32) {
        const half = bytes.length / 2;
        const mask = bytes.subarray(half);
        let prefix = 0;
        for (const b of mask) prefix += b.toString(2).replace(/0/g, "").length;
        return { kind: "IP", value: `${formatIp(bytes.subarray(0, half))}/${prefix}`, bytes };
      }
      if (bytes.length !== 4 && bytes.length !== 16)
        warnings.push({
          at: node.start,
          message: `IP address at byte ${formatCount(node.start)} is ${bytes.length} bytes`,
        });
      return { kind: "IP", value: formatIp(bytes), bytes };
    }
    case 8:
      return { kind: "registeredID", value: readOid(as(node, TAG.OID)) };
    default:
      throw new DerError(
        `general name at byte ${formatCount(node.start)} has an unknown tag`,
        node.start
      );
  }
}

const generalNames = (node: DerNode, warnings: DerWarning[]): GeneralName[] =>
  (node.children ?? []).map((child) => readGeneralName(child, warnings));

export interface ExtensionField {
  label: string;
  value: string;
}

export interface DecodedExtension {
  oid: string;
  name: string;
  critical: boolean;
  /** Certs has a decoder for it. A critical one it does not recognise, or whose value has an
   * `error`, fails Critical extensions. */
  known: boolean;
  fields: ExtensionField[];
  /** Why the value could not be read. */
  error?: string;
}

/** What checks, chains and the Names section need from the extensions. */
export interface CertInfo {
  basicConstraints?: { ca: boolean; pathLen?: number };
  keyUsage?: string[];
  extKeyUsage?: string[];
  subjectKeyId?: Uint8Array;
  authorityKeyId?: Uint8Array;
  names?: GeneralName[];
  ocsp: string[];
  caIssuers: string[];
  crl: string[];
}

const KEY_USAGE = [
  ["digitalSignature", "Digital signature"],
  ["contentCommitment", "Content commitment (non-repudiation)"],
  ["keyEncipherment", "Key encipherment"],
  ["dataEncipherment", "Data encipherment"],
  ["keyAgreement", "Key agreement"],
  ["keyCertSign", "Certificate signing"],
  ["cRLSign", "CRL signing"],
  ["encipherOnly", "Encipher only"],
  ["decipherOnly", "Decipher only"],
] as const;

const nameField = (name: GeneralName): ExtensionField => ({
  label: name.kind === "other" ? `Other name ${oidName(name.oid)}` : name.kind,
  value: name.value,
});

/** Turns an implicitly tagged INTEGER ([0] 5) into its number. */
const implicitInteger = (node: DerNode, warnings: DerWarning[]): number =>
  smallInteger(as(node, TAG.INTEGER), warnings);

type Decoder = (root: DerNode, info: CertInfo, warnings: DerWarning[]) => ExtensionField[];

const DECODERS: Record<string, Decoder> = {
  [OID.basicConstraints]: (root, info, warnings) => {
    expect(root, TAG.SEQUENCE, "basic constraints (SEQUENCE)", root.start);
    let ca = false;
    let pathLen: number | undefined;
    for (const child of kids(root)) {
      if (child.cls === 0 && child.tag === TAG.BOOLEAN) {
        ca = readBoolean(child, warnings);
        if (!ca)
          warnings.push({
            at: child.start,
            message: "basic constraints encode cA FALSE, though it is the default",
          });
      } else pathLen = smallInteger(child, warnings);
    }
    info.basicConstraints = { ca, ...(pathLen !== undefined ? { pathLen } : {}) };
    return [
      { label: "Certificate authority", value: ca ? "Yes (CA:TRUE)" : "No (CA:FALSE)" },
      ...(pathLen !== undefined
        ? [
            {
              label: "Path length",
              value: `${pathLen}: at most ${pathLen} intermediate${pathLen === 1 ? "" : "s"} below`,
            },
          ]
        : ca
          ? [{ label: "Path length", value: "No limit" }]
          : []),
    ];
  },
  [OID.keyUsage]: (root, info) => {
    const { bytes } = readBitString(root);
    const usages = KEY_USAGE.filter((_, bit) => (bytes[bit >> 3]! >> (7 - (bit & 7))) & 1);
    info.keyUsage = usages.map(([id]) => id);
    return [{ label: "Allows", value: usages.map(([, label]) => label).join(", ") || "Nothing" }];
  },
  [OID.extKeyUsage]: (root, info) => {
    expect(root, TAG.SEQUENCE, "extended key usage (SEQUENCE)", root.start);
    info.extKeyUsage = kids(root).map(readOid);
    return info.extKeyUsage.map((oid) => ({
      label: "Usage",
      value: knownOid(oid) ? `${oidName(oid)} (${oid})` : oid,
    }));
  },
  [OID.subjectKeyId]: (root, info) => {
    info.subjectKeyId = valueOf(expect(root, TAG.OCTET_STRING, "a key identifier", root.start));
    return [{ label: "Key ID", value: colonHex(info.subjectKeyId) }];
  },
  [OID.authorityKeyId]: (root, info, warnings) => {
    expect(root, TAG.SEQUENCE, "authority key identifier (SEQUENCE)", root.start);
    const fields: ExtensionField[] = [];
    for (const child of kids(root)) {
      if (child.cls === 2 && child.tag === 0) {
        info.authorityKeyId = valueOf(child);
        fields.push({ label: "Key ID", value: colonHex(info.authorityKeyId) });
      } else if (child.cls === 2 && child.tag === 1)
        for (const name of generalNames(child, warnings))
          fields.push({ ...nameField(name), label: "Issuer " + nameField(name).label });
      else if (child.cls === 2 && child.tag === 2)
        fields.push({ label: "Issuer serial", value: colonHex(valueOf(child)) });
    }
    return fields;
  },
  [OID.subjectAltName]: (root, info, warnings) => {
    expect(root, TAG.SEQUENCE, "subject alternative names (SEQUENCE)", root.start);
    info.names = generalNames(root, warnings);
    return info.names.map(nameField);
  },
  [OID.issuerAltName]: (root, _info, warnings) => {
    expect(root, TAG.SEQUENCE, "issuer alternative names (SEQUENCE)", root.start);
    return generalNames(root, warnings).map(nameField);
  },
  [OID.crlDistributionPoints]: (root, info, warnings) => {
    expect(root, TAG.SEQUENCE, "CRL distribution points (SEQUENCE)", root.start);
    const fields: ExtensionField[] = [];
    for (const point of kids(root)) {
      for (const part of point.children ?? []) {
        if (part.cls === 2 && part.tag === 0) {
          const full = part.children?.[0];
          if (full?.cls === 2 && full.tag === 0)
            for (const name of generalNames(full, warnings)) {
              if (name.kind === "URI") info.crl.push(name.value);
              fields.push({
                ...nameField(name),
                label: name.kind === "URI" ? "CRL" : nameField(name).label,
              });
            }
          else fields.push({ label: "Relative name", value: hex(valueOf(part)) });
        } else if (part.cls === 2 && part.tag === 2)
          for (const name of generalNames(part, warnings))
            fields.push({ ...nameField(name), label: "CRL issuer" });
        else if (part.cls === 2 && part.tag === 1)
          fields.push({ label: "Reasons", value: hex(valueOf(part)) });
      }
    }
    return fields;
  },
  [OID.authorityInfoAccess]: (root, info, warnings) => {
    expect(root, TAG.SEQUENCE, "authority information access (SEQUENCE)", root.start);
    return kids(root).map((access) => {
      expect(access, TAG.SEQUENCE, "an access description", access.start);
      const method = readOid(kids(access)[0]!);
      const name = readGeneralName(kids(access)[1]!, warnings);
      if (name.kind === "URI" && method === OID.ocsp) info.ocsp.push(name.value);
      if (name.kind === "URI" && method === OID.caIssuers) info.caIssuers.push(name.value);
      return { label: oidName(method), value: name.value };
    });
  },
  [OID.certificatePolicies]: (root) => {
    expect(root, TAG.SEQUENCE, "certificate policies (SEQUENCE)", root.start);
    const fields: ExtensionField[] = [];
    for (const policy of kids(root)) {
      const oid = readOid(kids(policy)[0]!);
      fields.push({ label: "Policy", value: knownOid(oid) ? `${oidName(oid)} (${oid})` : oid });
      for (const qualifier of kids(policy)[1]?.children ?? []) {
        const id = readOid(kids(qualifier)[0]!);
        const value = kids(qualifier)[1];
        if (id === "1.3.6.1.5.5.7.2.1" && value && isStringTag(value))
          fields.push({ label: "CPS", value: readString(value).text });
        else if (value) {
          const text = (value.children ?? [])
            .filter(isStringTag)
            .map((node) => readString(node).text);
          fields.push({ label: oidName(id), value: text.join(" ") || hex(valueOf(value)) });
        }
      }
    }
    return fields;
  },
  [OID.nameConstraints]: (root, _info, warnings) => {
    expect(root, TAG.SEQUENCE, "name constraints (SEQUENCE)", root.start);
    const fields: ExtensionField[] = [];
    for (const subtrees of kids(root)) {
      const label = subtrees.tag === 0 ? "Permitted" : "Excluded";
      for (const subtree of subtrees.children ?? []) {
        const name = readGeneralName(kids(subtree)[0]!, warnings);
        fields.push({ label: `${label} ${name.kind}`, value: name.value });
      }
    }
    return fields;
  },
  [OID.policyConstraints]: (root, _info, warnings) => {
    expect(root, TAG.SEQUENCE, "policy constraints (SEQUENCE)", root.start);
    return kids(root).map((child) => ({
      label: child.tag === 0 ? "Require explicit policy after" : "Inhibit policy mapping after",
      value: `${implicitInteger(child, warnings)} certificates`,
    }));
  },
  [OID.inhibitAnyPolicy]: (root, _info, warnings) => [
    { label: "Skip certificates", value: String(smallInteger(root, warnings)) },
  ],
  [OID.tlsFeature]: (root, _info, warnings) => {
    expect(root, TAG.SEQUENCE, "TLS features (SEQUENCE)", root.start);
    return kids(root).map((child) => {
      const feature = smallInteger(child, warnings);
      return {
        label: "Feature",
        value:
          feature === 5
            ? "status_request (OCSP must-staple)"
            : feature === 17
              ? "status_request_v2"
              : String(feature),
      };
    });
  },
  [OID.sctList]: (root) => [
    {
      label: "Embedded SCT list",
      value: `${formatCount(valueOf(expect(root, TAG.OCTET_STRING, "an SCT list", root.start)).length)} bytes`,
    },
  ],
  [OID.precertPoison]: (root) => {
    expect(root, TAG.NULL, "NULL", root.start);
    return [
      {
        label: "Precertificate",
        value: "A poisoned precertificate for Certificate Transparency, not for use",
      },
    ];
  },
};

/** An ASN.1 outline of DER, one line a node: "SEQUENCE", "  INTEGER 5", "  UTF8String "x"". */
export function outline(bytes: Uint8Array): string[] {
  const lines: string[] = [];
  const visit = (node: DerNode, depth: number) => {
    const pad = "  ".repeat(depth);
    if (node.children) {
      lines.push(pad + tagName(node));
      for (const child of node.children) visit(child, depth + 1);
      return;
    }
    let value: string;
    try {
      if (node.cls === 0 && node.tag === TAG.INTEGER)
        value = readInteger(node, []).value.toString();
      else if (node.cls === 0 && node.tag === TAG.OID) value = readOid(node);
      else if (isStringTag(node)) value = JSON.stringify(readString(node).text);
      else if (node.cls === 0 && node.tag === TAG.BOOLEAN)
        value = readBoolean(node, []) ? "TRUE" : "FALSE";
      else value = hex(valueOf(node));
    } catch {
      value = hex(valueOf(node));
    }
    lines.push(`${pad}${tagName(node)}${value ? " " + value : ""}`);
  };
  try {
    visit(parseDer(bytes, []).node, 0);
  } catch {
    lines.push(hex(bytes));
  }
  return lines;
}

/** Decodes each extension; one that cannot be read keeps its error and its hex. */
export function decodeExtensions(
  extensions: Extension[],
  warnings: DerWarning[]
): { decoded: DecodedExtension[]; info: CertInfo } {
  const info: CertInfo = { ocsp: [], caIssuers: [], crl: [] };
  const decoded = extensions.map((ext): DecodedExtension => {
    const decoder = DECODERS[ext.oid];
    const base = {
      oid: ext.oid,
      name: oidName(ext.oid),
      critical: ext.critical,
      known: Boolean(decoder),
    };
    if (!decoder)
      return {
        ...base,
        fields: [
          { label: "Value", value: outline(ext.value).join("\n") },
          { label: "Hex", value: hex(ext.value) },
        ],
      };
    const own: DerWarning[] = [];
    try {
      const { node, trailing } = parseDer(ext.value, own);
      if (trailing) throw new DerError(`${formatCount(trailing)} bytes after the value`, node.end);
      const fields = decoder(node, info, own);
      for (const warning of own)
        warnings.push({ at: ext.at, message: `${base.name}: ${warning.message}` });
      return { ...base, fields };
    } catch (error) {
      // A shape the decoder does not expect reads as unreadable, in words rather than a TypeError.
      const message =
        error instanceof DerError ? error.message : "its structure is not as expected";
      warnings.push({ at: ext.at, message: `${base.name} cannot be read: ${message}` });
      return {
        ...base,
        fields: [{ label: "Hex", value: hex(ext.value) }],
        error: message,
      };
    }
  });
  return { decoded, info };
}
