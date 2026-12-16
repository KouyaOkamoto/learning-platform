/** owner/repo の形。GitHub のユーザ名・リポジトリ名の規則に合わせる。 */
const REPO_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

export type RepoName = string & { readonly __brand: "RepoName" };

/** 入力を owner/repo に正規化する。GitHub の URL も受け付ける。形が不正なら null。 */
export function parseRepoName(input: string): RepoName | null {
  let s = input.trim();
  const url = s.match(/^https?:\/\/github\.com\/([^/]+\/[^/#?]+)/i);
  if (url) s = url[1]!;
  s = s.replace(/\.git$/, "").replace(/\/+$/, "");
  if (!REPO_PATTERN.test(s) || s.split("/")[1] === "." || s.split("/")[1] === "..") return null;
  return s as RepoName;
}
