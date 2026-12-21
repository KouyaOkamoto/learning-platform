// ユーザに配るテンプレートリポジトリ。中身はこのリポジトリの templates/ から切り出したもの。

export const PROBLEM_TEMPLATE_REPO = "KouyaOkamoto/dojo-problems-template";
export const PROGRESS_TEMPLATE_REPO = "KouyaOkamoto/dojo-progress-template";

/** テンプレートのリポジトリのページ。 */
export function templatePageUrl(repo: string): string {
  return `https://github.com/${repo}`;
}

/**
 * GitHub の「このテンプレートから新しいリポジトリを作る」画面。
 * private を付けると、公開範囲を Private にした状態で開く（ユーザは画面で変えられる）。
 */
export function templateGenerateUrl(repo: string, options: { private?: boolean } = {}): string {
  const [owner = "", name = ""] = repo.split("/");
  const params = new URLSearchParams({ template_name: name, template_owner: owner });
  if (options.private) params.set("visibility", "private");
  return `https://github.com/new?${params}`;
}

/** 問題リポジトリを作った直後に、AIエージェントへ最初に送る依頼文の例。 */
export const FIRST_PROBLEM_REQUEST = [
  "このリポジトリの AGENTS.md に従って、問題を作ってください。",
  "dojo-manifest.json の repository が空なら、このリポジトリの owner/repo を入れてください。",
  "",
  "作りたい問題: Java の Stream API で集計する練習をしたいです。難易度2〜3で5問。",
].join("\n");
