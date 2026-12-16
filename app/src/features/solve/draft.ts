import { readLocal, removeLocal, writeLocal } from "../../shared/storage";
import type { FileMap } from "./workspace";

// 解答中のコードを問題ごとに一時保存する（ページを移っても消えないように）。
// 中身は { files: { ファイル名: コード } }。形の違う古いデータは読まない。
const key = (repo: string, id: string) => `draft:${repo}:${id}`;

export function loadDraft(repo: string, id: string): FileMap | null {
  const v = readLocal<unknown>(key(repo, id), null);
  if (!v || typeof v !== "object" || !("files" in v)) return null;
  const files = (v as { files: unknown }).files;
  if (!files || typeof files !== "object") return null;
  return Object.fromEntries(Object.entries(files).filter(([, code]) => typeof code === "string")) as FileMap;
}
export function saveDraft(repo: string, id: string, files: FileMap): void {
  writeLocal(key(repo, id), { files });
}
export function clearDraft(repo: string, id: string): void {
  removeLocal(key(repo, id));
}
