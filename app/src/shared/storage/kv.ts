// 問題のキャッシュなど大きめのデータを IndexedDB に置く。使えない環境ではメモリに置く。
export interface KeyValueStore<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export function createMemoryStore<T>(): KeyValueStore<T> {
  const map = new Map<string, T>();
  return {
    async get(key) {
      return structuredClone(map.get(key));
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    },
    async delete(key) {
      map.delete(key);
    },
    async keys() {
      return [...map.keys()];
    },
  };
}

const DB_NAME = "useclaude-dojo";
const DB_VERSION = 2;
const STORES = ["problem-cache", "history"] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run<R>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  return openDb().then(
    (db) =>
      new Promise<R>((resolve, reject) => {
        const req = fn(db.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function createIdbStore<T>(store: StoreName): KeyValueStore<T> {
  return {
    get: (key) => run(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
    set: (key, value) => run(store, "readwrite", (s) => s.put(value, key)).then(() => undefined),
    delete: (key) => run(store, "readwrite", (s) => s.delete(key)).then(() => undefined),
    keys: () => run(store, "readonly", (s) => s.getAllKeys()).then((ks) => ks.map(String)),
  };
}

/** IndexedDB が使えればそれを、だめならメモリを使う。 */
export async function openStore<T>(store: StoreName): Promise<{ store: KeyValueStore<T>; persistent: boolean }> {
  try {
    if (typeof indexedDB === "undefined") throw new Error("no indexedDB");
    await openDb();
    return { store: createIdbStore<T>(store), persistent: true };
  } catch {
    return { store: createMemoryStore<T>(), persistent: false };
  }
}
