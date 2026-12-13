import { afterEach, describe, expect, test } from "bun:test";
import { fakeIndexedDB } from "./fake-idb.js";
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

  test("a write that throws aborts its transaction, leaving the store as it was", async () => {
    const fake = fakeIndexedDB();
    g.indexedDB = fake;
    const store = openStore(
      options((d, old) => {
        if (old < 1) d.createObjectStore("projects", { keyPath: "project.id" });
      })
    );
    await store.writing((s) => void s.put({ project: { id: "a", name: "A" } }));
    await expect(
      store.writing(async (s) => {
        s.put({ project: { id: "b", name: "B" } });
        await store.request(s.delete("a"));
        throw new Error("refused");
      })
    ).rejects.toThrow("refused");
    // Past the point where a transaction left open would commit by itself.
    await Bun.sleep(5);
    expect([...fake.records("tools-tasks", "projects").keys()]).toEqual(["a"]);
    expect(await store.writing((s) => store.request(s.getAll()))).toEqual([
      { project: { id: "a", name: "A" } },
    ]);
  });

  test("onChange without BroadcastChannel is a no-op", () => {
    g.BroadcastChannel = undefined;
    const store = openStore(options(() => {}));
    const off = store.onChange(() => {});
    expect(off()).toBeUndefined();
    store.announce();
  });
});
