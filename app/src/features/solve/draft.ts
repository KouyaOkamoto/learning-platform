import { readLocal, removeLocal, writeLocal } from "../../shared/storage";

// 解答中のコードを問題ごとに一時保存する（ページを移っても消えないように）。
const key = (repo: string, id: string) => `draft:${repo}:${id}`;

export function loadDraft(repo: string, id: string): string | null {
  return readLocal<string | null>(key(repo, id), null);
}
export function saveDraft(repo: string, id: string, code: string): void {
  writeLocal(key(repo, id), code);
}
export function clearDraft(repo: string, id: string): void {
  removeLocal(key(repo, id));
}
