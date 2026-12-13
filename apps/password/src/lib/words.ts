/**
 * The EFF large word list as an array. The lazy entry: `main.ts` imports this the first time
 * Passphrase is shown, so Password and PIN never load or parse it.
 */
import { EFF_LARGE } from "./eff-large.js";

export const WORDS: readonly string[] = EFF_LARGE.split("\n");
