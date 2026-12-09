import { afterEach, describe, expect, test } from "bun:test";
import { openStore } from "./idb.js";

const g = globalThis as Record<string, unknown>;
const saved = { indexedDB: g.indexedDB, BroadcastChannel: g.BroadcastChannel };
afterEach(() => {
  g.indexedDB = saved.indexedDB;
  g.BroadcastChannel = saved.BroadcastChannel;
});

const options = (upgrade: (db: IDBDatabase, old: number) => void) => ({
  name: "tools-tasks",
  version: 1,
  store: "projects",
  upgrade,
  channel: "tools-tasks",
  openError: "Could not open.",
});

describe("openStore", () => {
  test("opens the named database at its version and runs the upgrade", async () => {
    const calls: unknown[] = [];
    const created: unknown[] = [];
    const tx = {
      objectStore: () => ({ marker: "store" }),
      commit() {
        queueMicrotask(() => this.oncomplete?.());
      },
      oncomplete: undefined as undefined | (() => void),
    };
    const db = {
      createObjectStore: (name: string, opts: unknown) => created.push([name, opts]),
      transaction: () => tx,
    };
    g.indexedDB = {
      open(name: string, version: number) {
        calls.push([name, version]);
        const req: Record<string, unknown> = { result: db };
        queueMicrotask(() => {
          (req.onupgradeneeded as (e: unknown) => void)({ oldVersion: 0 });
          (req.onsuccess as () => void)();
        });
        return req;
      },
    };
    const store = openStore(
      options((d, old) => {
        if (old < 1) d.createObjectStore("projects", { keyPath: "project.id" });
      })
    );
    expect(calls).toEqual([]);
    expect(await store.writing(() => 1)).toBe(1);
    expect(calls).toEqual([["tools-tasks", 1]]);
    expect(created).toEqual([["projects", { keyPath: "project.id" }]]);
  });

  test("rejects when the browser has no IndexedDB", async () => {
    g.indexedDB = undefined;
    const store = openStore(options(() => {}));
    await expect(store.writing(() => 1)).rejects.toThrow("This browser has no IndexedDB storage.");
  });

  test("onChange without BroadcastChannel is a no-op", () => {
    g.BroadcastChannel = undefined;
    const store = openStore(options(() => {}));
    const off = store.onChange(() => {});
    expect(off()).toBeUndefined();
    store.announce();
  });
});
