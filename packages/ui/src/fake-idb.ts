/**
 * For tests only: the little of IndexedDB that `openStore` uses, in memory. A transaction works on
 * a copy of its store and keeps it only when it commits (on `commit()`, or once nothing is pending
 * when control returns to the event loop), so an aborted one leaves nothing behind.
 * Install it as `globalThis.indexedDB`; `records` reads or seeds a store directly.
 */

type Listener = ((event: unknown) => void) | null;

interface FakeRequest<T> {
  result: T;
  error: DOMException | null;
  onsuccess: Listener;
  onerror: Listener;
}

interface FakeStore {
  keyPath: string;
  records: Map<string, unknown>;
}

const keyOf = (value: unknown, keyPath: string): string => {
  let at: unknown = value;
  for (const part of keyPath.split(".")) at = (at as Record<string, unknown>)[part];
  return String(at);
};

export interface FakeIndexedDB {
  open(name: string, version: number): unknown;
  /** The records of one store, by key: read them, or seed them before a test. */
  records(name: string, store: string): Map<string, unknown>;
}

export function fakeIndexedDB(): FakeIndexedDB {
  const databases = new Map<string, { version: number; stores: Map<string, FakeStore> }>();

  function connection(stores: Map<string, FakeStore>) {
    return {
      createObjectStore(store: string, options: { keyPath: string }) {
        stores.set(store, { keyPath: options.keyPath, records: new Map() });
      },
      transaction(store: string) {
        const target = stores.get(store);
        if (!target) throw new DOMException(`No store ${store}`, "NotFoundError");
        const staged = new Map(target.records);
        let state: "active" | "committed" | "aborted" = "active";
        let pending = 0;
        // As in a browser: with nothing pending once control returns to the event loop, it commits.
        const autoCommit = () =>
          setTimeout(() => {
            if (state === "active" && pending === 0) tx.commit();
          });
        const tx = {
          error: null as DOMException | null,
          oncomplete: null as Listener,
          onerror: null as Listener,
          onabort: null as Listener,
          objectStore: () => objectStore,
          commit() {
            if (state !== "active") throw new DOMException("Finished", "InvalidStateError");
            state = "committed";
            queueMicrotask(() => {
              target.records.clear();
              for (const [key, value] of staged) target.records.set(key, value);
              tx.oncomplete?.({});
            });
          },
          abort() {
            if (state !== "active") throw new DOMException("Finished", "InvalidStateError");
            state = "aborted";
            queueMicrotask(() => tx.onabort?.({}));
          },
        };
        function ask<T>(run: () => T): FakeRequest<T> {
          if (state !== "active")
            throw new DOMException("Transaction finished", "TransactionInactiveError");
          const req: FakeRequest<T> = {
            result: undefined as T,
            error: null,
            onsuccess: null,
            onerror: null,
          };
          pending++;
          queueMicrotask(() => {
            pending--;
            req.result = run();
            req.onsuccess?.({ target: req });
            autoCommit();
          });
          return req;
        }
        const objectStore = {
          get: (key: string) => ask(() => structuredClone(staged.get(key))),
          getAll: () => ask(() => [...staged.values()].map((v) => structuredClone(v))),
          put: (value: unknown) =>
            ask(() => {
              const key = keyOf(value, target.keyPath);
              staged.set(key, structuredClone(value));
              return key;
            }),
          delete: (key: string) => ask(() => void staged.delete(key)),
          clear: () => ask(() => staged.clear()),
        };
        autoCommit();
        return tx;
      },
      close() {},
      onversionchange: null as Listener,
      onclose: null as Listener,
    };
  }

  return {
    open(name, version) {
      const req = {
        result: undefined as unknown,
        error: null,
        onupgradeneeded: null as Listener,
        onsuccess: null as Listener,
        onerror: null as Listener,
      };
      queueMicrotask(() => {
        let db = databases.get(name);
        const oldVersion = db?.version ?? 0;
        db ??= { version, stores: new Map() };
        databases.set(name, db);
        req.result = connection(db.stores);
        if (oldVersion < version) {
          db.version = version;
          req.onupgradeneeded?.({ oldVersion });
        }
        req.onsuccess?.({});
      });
      return req;
    },
    records(name, store) {
      const found = databases.get(name)?.stores.get(store);
      if (!found) throw new Error(`No store ${name}/${store}: open it first`);
      return found.records;
    },
  };
}
