// 設定などの小さなデータをブラウザの localStorage に置く。使えない環境ではメモリに置く。
const PREFIX = "dojo:v1:";
const memory = new Map<string, string>();

function backend(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    const s = globalThis.localStorage;
    const probe = `${PREFIX}__probe`;
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
      removeItem: (k) => void memory.delete(k),
    };
  }
}

export function readLocal<T>(key: string, fallback: T): T {
  const raw = backend().getItem(PREFIX + key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown): void {
  backend().setItem(PREFIX + key, JSON.stringify(value));
}

export function removeLocal(key: string): void {
  backend().removeItem(PREFIX + key);
}

/** localStorage が使えず、メモリに置いているかどうか（画面で注意を出すため）。 */
export function isLocalStoragePersistent(): boolean {
  try {
    const s = globalThis.localStorage;
    s.setItem(`${PREFIX}__probe`, "1");
    s.removeItem(`${PREFIX}__probe`);
    return true;
  } catch {
    return false;
  }
}
