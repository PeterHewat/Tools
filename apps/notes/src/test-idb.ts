/**
 * For tests: one in-memory IndexedDB for every test file that reaches the store. The store opens
 * lazily and keeps its connection, so it must be the same fake however many files use it.
 */
import { fakeIndexedDB } from "@tools/ui/fake-idb";

const g = globalThis as Record<string, unknown>;
export const fake = fakeIndexedDB();
g.indexedDB = fake;
// No other tabs to tell.
g.BroadcastChannel = undefined;

/** The notes store's records by ID, as stored (`{ v, note }`). */
export const stored = () => fake.records("tools-notes", "notes");
