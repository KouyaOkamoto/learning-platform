// GitHub REST API クライアント。ブラウザから api.github.com を直接呼ぶ。
// トークンを扱うのはこのモジュールだけにし、機能からはここを経由する。
import { parseRepoName, type RepoName } from "./repository";

const API = "https://api.github.com";

export type GitHubErrorKind = "not-found" | "unauthorized" | "rate-limited" | "too-large" | "network" | "other";

export class GitHubError extends Error {
  constructor(
    readonly kind: GitHubErrorKind,
    message: string,
    readonly status?: number,
    readonly resetAt?: Date,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

export interface RepoInfo {
  private: boolean;
  defaultBranch: string;
}

export interface CompareResult {
  /** 変更されたファイルのパス。false なら件数が多すぎて一覧が得られなかった。 */
  changedPaths: string[] | false;
}

export interface GitHubClient {
  getRepoInfo(repo: RepoName): Promise<RepoInfo>;
  /** 既定ブランチの最新コミットの SHA。 */
  getHeadCommit(repo: RepoName): Promise<string>;
  /** 指定コミット時点のファイルをテキストで取得する。maxBytes を超えたら too-large。 */
  getFileText(repo: RepoName, path: string, ref: string, maxBytes: number): Promise<string>;
  compareCommits(repo: RepoName, base: string, head: string): Promise<CompareResult>;
}

export interface ClientOptions {
  token?: string;
  fetch?: typeof fetch;
}

const SHA = /^[0-9a-f]{40}$/;
// GitHub の compare API はこれ以上の件数を返さない。
const COMPARE_FILE_LIMIT = 300;

export function createGitHubClient(options: ClientOptions = {}): GitHubClient {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  function headers(accept: string): HeadersInit {
    const h: Record<string, string> = { Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
    if (options.token) h.Authorization = `Bearer ${options.token}`;
    return h;
  }

  async function request(path: string, accept: string): Promise<Response> {
    let res: Response;
    try {
      res = await doFetch(`${API}${path}`, { headers: headers(accept), cache: "no-store", credentials: "omit" });
    } catch (err) {
      throw new GitHubError("network", `GitHub に接続できません: ${(err as Error).message}`);
    }
    if (res.ok) return res;
    throw toError(res);
  }

  function repoPath(repo: RepoName): string {
    if (parseRepoName(repo) !== repo) throw new GitHubError("other", `不正なリポジトリ名です: ${repo}`);
    const [owner, name] = repo.split("/") as [string, string];
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  }

  return {
    async getRepoInfo(repo) {
      const res = await request(repoPath(repo), "application/vnd.github+json");
      const json = (await res.json()) as { private?: boolean; default_branch?: string };
      return { private: json.private === true, defaultBranch: json.default_branch ?? "main" };
    },

    async getHeadCommit(repo) {
      const res = await request(`${repoPath(repo)}/commits/HEAD`, "application/vnd.github.sha");
      const sha = (await res.text()).trim();
      if (!SHA.test(sha)) throw new GitHubError("other", "コミットの SHA を取得できませんでした");
      return sha;
    },

    async getFileText(repo, path, ref, maxBytes) {
      if (!SHA.test(ref)) throw new GitHubError("other", `不正なコミットです: ${ref}`);
      if (path.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
        throw new GitHubError("other", `不正なパスです: ${path}`);
      }
      const encoded = path.split("/").map(encodeURIComponent).join("/");
      const res = await request(`${repoPath(repo)}/contents/${encoded}?ref=${ref}`, "application/vnd.github.raw+json");
      return readLimited(res, maxBytes, path);
    },

    async compareCommits(repo, base, head) {
      if (!SHA.test(base) || !SHA.test(head)) throw new GitHubError("other", "不正なコミットです");
      const res = await request(`${repoPath(repo)}/compare/${base}...${head}?per_page=100`, "application/vnd.github+json");
      const json = (await res.json()) as { files?: Array<{ filename: string; previous_filename?: string }> };
      const files = json.files ?? [];
      if (files.length >= COMPARE_FILE_LIMIT) return { changedPaths: false };
      return { changedPaths: files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename])) };
    },
  };
}

function toError(res: Response): GitHubError {
  const remaining = res.headers.get("x-ratelimit-remaining");
  if ((res.status === 403 || res.status === 429) && (remaining === "0" || res.status === 429)) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const resetAt = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000) : undefined;
    return new GitHubError("rate-limited", "GitHub API の利用回数の上限に達しました", res.status, resetAt);
  }
  if (res.status === 401) return new GitHubError("unauthorized", "アクセストークンが無効か、期限切れです", 401);
  if (res.status === 403) return new GitHubError("unauthorized", "このリポジトリを読む権限がありません", 403);
  if (res.status === 404) {
    return new GitHubError("not-found", "見つかりません（非公開リポジトリならアクセストークンが必要です）", 404);
  }
  return new GitHubError("other", `GitHub API がエラーを返しました（${res.status}）`, res.status);
}

/** 本文を maxBytes まで読み、超えたら読むのをやめて too-large にする。 */
async function readLimited(res: Response, maxBytes: number, label: string): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new GitHubError("too-large", `${label} が大きすぎます（${declared} バイト、上限 ${maxBytes}）`);
  }
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).length > maxBytes) throw new GitHubError("too-large", `${label} が大きすぎます`);
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new GitHubError("too-large", `${label} が大きすぎます（上限 ${maxBytes} バイト）`);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}
