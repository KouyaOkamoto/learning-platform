// デモ用ビルド（VITE_DEMO=1）で使う、記入例の問題リポジトリを返す偽の GitHub クライアント。
// GitHub に通信できない環境（プレビュー用のアーティファクトなど）で画面を確かめるためのもの。
import { GitHubError, type GitHubClient } from "./client";

import { DEMO_PROGRESS_REPO, DEMO_REPO } from "./demo-repo";

// 進捗管理リポジトリ。記入例の1週間分から始め、書き込みはページを開いている間だけ残る。
const progressFixtures = import.meta.glob("../../../../tools/fixtures/progress-repo/**/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
let shaCounter = 0;
const nextSha = () => (++shaCounter).toString(16).padStart(40, "0");
const progressFiles = new Map<string, { text: string; sha: string }>(
  Object.entries(progressFixtures).map(([k, text]) => [k.replace(/^.*\/tools\/fixtures\/progress-repo\//, ""), { text, sha: nextSha() }]),
);
let progressVersion = 0;
const progressHead = () => `de31${progressVersion.toString(16).padStart(36, "0")}`;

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
      if (repo === DEMO_PROGRESS_REPO) return { private: true, defaultBranch: "main", canPush: true };
      if (repo !== DEMO_REPO) throw notFound();
      return { private: false, defaultBranch: "main", canPush: false };
    },
    async getHeadCommit(repo) {
      if (repo === DEMO_PROGRESS_REPO) return progressHead();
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
    async getLatestFile(repo, path) {
      if (repo !== DEMO_PROGRESS_REPO) throw notFound();
      return progressFiles.get(path) ?? null;
    },
    async putFile(repo, path, text, _message, sha) {
      if (repo !== DEMO_PROGRESS_REPO) throw notFound();
      const current = progressFiles.get(path);
      if ((current?.sha ?? null) !== sha) throw new GitHubError("conflict", "ファイルがその間に更新されていました", 409);
      const next = nextSha();
      progressFiles.set(path, { text, sha: next });
      progressVersion++;
      return next;
    },
    async listTree(repo) {
      if (repo !== DEMO_PROGRESS_REPO) throw notFound();
      const entries = [...progressFiles].map(([path, f]) => ({ path, sha: f.sha, size: new TextEncoder().encode(f.text).length }));
      return { entries, truncated: false };
    },
    async getBlobText(repo, sha) {
      const file = repo === DEMO_PROGRESS_REPO ? [...progressFiles.values()].find((f) => f.sha === sha) : undefined;
      if (!file) throw notFound();
      return file.text;
    },
  };
}
