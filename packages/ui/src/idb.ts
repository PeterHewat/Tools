/**
 * One IndexedDB database with one object store, as the apps that keep their data in the browser
 * use it: opened lazily, every write one read-write transaction that resolves only once it has
 * completed, and the app's other tabs told on a BroadcastChannel after each change.
 */

export interface StoreOptions {
  /** IndexedDB database name. */
  name: string;
  /** The database's own version, for its stores. */
  version: number;
  /** The one object store transactions use. */
  store: string;
  /** Creates or changes the stores when the database is new or older than `version`. */
  upgrade(db: IDBDatabase, oldVersion: number): void;
  /** BroadcastChannel name. */
  channel: string;
  /** The message when `indexedDB.open` fails without an error of its own. */
  openError: string;
}

export interface OpenedStore {
  /**
   * Runs `work` in one read-write transaction and resolves with its result once the transaction
   * has completed. If `work` throws, the transaction is aborted, so nothing it queued is kept.
   * `work` may await only requests on `store`; anything else would let the transaction finish.
   */
  writing<T>(work: (store: IDBObjectStore) => T | Promise<T>): Promise<T>;
  request<T>(req: IDBRequest<T>): Promise<T>;
  /** Tells the app's other tabs that the store changed; they reload what they show. */
  announce(): void;
  /** Calls `listener` whenever another tab changes the store. Returns an unsubscribe. */
  onChange(listener: () => void): () => void;
  /** Asks once for storage the browser will not clear under pressure. Refusal changes nothing. */
  persist(): void;
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = (e) =>
      reject((e.target as IDBRequest | null)?.error ?? tx.error ?? new Error("Could not save."));
    tx.onabort = () => reject(tx.error ?? new Error("Saving was stopped (is storage full?)."));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Nothing is opened until the first `writing` call. */
export function openStore(options: StoreOptions): OpenedStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  let persistAsked = false;
  let channel: BroadcastChannel | null | undefined;

  function persist(): void {
    if (persistAsked) return;
    persistAsked = true;
    try {
      void navigator.storage?.persist?.().catch(() => {});
    } catch {
      // Not offered here.
    }
  }

  function openDb(): Promise<IDBDatabase> {
    persist();
    dbPromise ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("This browser has no IndexedDB storage."));
        return;
      }
      const req = indexedDB.open(options.name, options.version);
      req.onupgradeneeded = (e) => options.upgrade(req.result, e.oldVersion);
      req.onsuccess = () => {
        const db = req.result;
        // A newer version of the app in another tab needs this connection gone before it upgrades.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        // The browser closed it (site data cleared): the next call opens a new connection.
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error(options.openError));
      };
    });
    return dbPromise;
  }

  async function writing<T>(work: (store: IDBObjectStore) => T | Promise<T>): Promise<T> {
    const db = await openDb();
    const tx = db.transaction(options.store, "readwrite");
    const done = completed(tx);
    // Keeps a failed request from also surfacing as an unhandled rejection when `done` rejects first.
    done.catch(() => {});
    let result: T;
    try {
      result = await work(tx.objectStore(options.store));
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already finished.
      }
      throw error;
    }
    // Nothing more is queued: commit now rather than when the event loop comes round, so a save
    // made as the page is left (`pagehide`) is not lost with it.
    tx.commit?.();
    await done;
    return result;
  }

  const getChannel = (): BroadcastChannel | null =>
    (channel ??=
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(options.channel));

  return {
    writing,
    request,
    persist,
    announce: () => getChannel()?.postMessage("changed"),
    onChange(listener) {
      const ch = getChannel();
      if (!ch) return () => {};
      const handle = () => listener();
      ch.addEventListener("message", handle);
      return () => ch.removeEventListener("message", handle);
    },
  };
}
