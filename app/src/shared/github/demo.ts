// デモ用ビルド（VITE_DEMO=1）で使う、記入例の問題リポジトリを返す偽の GitHub クライアント。
// GitHub に通信できない環境（プレビュー用のアーティファクトなど）で画面を確かめるためのもの。
import { GitHubError, type GitHubClient } from "./client";

import { DEMO_REPO } from "./demo-repo";

const DEMO_COMMIT = "de30".padEnd(40, "0");

const files = import.meta.glob("../../../../tools/fixtures/problem-repo/**/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export function createDemoClient(): GitHubClient {
  const byPath: Record<string, string> = Object.fromEntries(
    Object.entries(files).map(([k, v]) => [k.replace(/^.*\/tools\/fixtures\/problem-repo\//, ""), v]),
  );
  const notFound = () => new GitHubError("not-found", "デモ用ビルドでは記入例のリポジトリだけを使えます", 404);
  return {
    async getRepoInfo(repo) {
      if (repo !== DEMO_REPO) throw notFound();
      return { private: false, defaultBranch: "main" };
    },
    async getHeadCommit(repo) {
      if (repo !== DEMO_REPO) throw notFound();
      return DEMO_COMMIT;
    },
    async getFileText(repo, path) {
      const text = repo === DEMO_REPO ? byPath[path] : undefined;
      if (text === undefined) throw notFound();
      return text;
    },
    async compareCommits() {
      return { changedPaths: [] };
    },
  };
}
