/**
 * Certs' settings, kept in this browser: the zone dates are shown in, and how fingerprints are
 * written. Read field by field, each with its default for anything missing or unknown, so a later
 * field never makes these unreadable.
 */

import { readStored, writeStored } from "@tools/ui";
import type { FingerprintStyle } from "./lib/checks.js";
import type { Zone } from "./lib/time.js";

const KEY = "tools.certs.prefs";

export interface Prefs {
  zone: Zone;
  fingerprints: FingerprintStyle;
}

export function readPrefs(): Prefs {
  const raw = readStored(KEY);
  const stored =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    zone: stored.zone === "local" ? "local" : "utc",
    fingerprints:
      stored.fingerprints === "hex" || stored.fingerprints === "base64"
        ? stored.fingerprints
        : "colons",
  };
}

export function writePrefs(prefs: Prefs): void {
  writeStored(KEY, prefs);
}
