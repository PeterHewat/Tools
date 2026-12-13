/** Test helper: the committed fixtures' DER, one entry a PEM block. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fromBase64 } from "@tools/bytes";

export const fixtureText = (name: string): string =>
  readFileSync(join(import.meta.dir, "fixtures", name + ".pem"), "utf8");

export const fixture = (name: string): Uint8Array<ArrayBuffer>[] =>
  [...fixtureText(name).matchAll(/-----BEGIN [^-]+-----([^-]+)-----END/g)].map((m) =>
    fromBase64(m[1]!)
  );
