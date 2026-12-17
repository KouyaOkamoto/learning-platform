import { readLocal, removeLocal, writeLocal } from "../../shared/storage";

// 記録していない挑戦の途中経過（取り組んだ時間・見たヒントの数）を問題ごとに保存する。
// 下書きのコードと同じく、ページを離れて戻っても続きから数えるため。記録・再挑戦で消す。
export interface SessionState {
  /** 挑戦を始めた日時 */
  startedAt: string;
  /** これまでに数えた時間（ミリ秒。タブが見えていた間だけ） */
  elapsedMs: number;
  hintsShown: number;
}

const key = (repo: string, id: string) => `session:${repo}:${id}`;

export function loadSession(repo: string, id: string): SessionState | null {
  const v = readLocal<unknown>(key(repo, id), null);
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.startedAt !== "string" || Number.isNaN(Date.parse(o.startedAt))) return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  return { startedAt: o.startedAt, elapsedMs: num(o.elapsedMs), hintsShown: Math.floor(num(o.hintsShown)) };
}

export function saveSession(repo: string, id: string, state: SessionState): void {
  writeLocal(key(repo, id), state);
}

export function clearSession(repo: string, id: string): void {
  removeLocal(key(repo, id));
}
