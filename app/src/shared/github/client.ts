// GitHub REST API クライアント。ブラウザから api.github.com を直接呼ぶ。
// トークンを扱うのはこのモジュールだけにし、機能からはここを経由する。
import { parseRepoName, type RepoName } from "./repository";

const API = "https://api.github.com";

export type GitHubErrorKind = "not-found" | "unauthorized" | "rate-limited" | "too-large" | "conflict" | "network" | "other";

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
  /** トークンでこのリポジトリに書き込めるか。トークンなしなど、わからなければ null。 */
  canPush: boolean | null;
}

export interface FileWithSha {
  text: string;
  /** ファイルの blob SHA。更新するときに渡す（その間に他で書き換えられていたら conflict になる）。 */
  sha: string;
}

export interface CompareResult {
  /** 変更されたファイルのパス。false なら件数が多すぎて一覧が得られなかった。 */
  changedPaths: string[] | false;
}

export interface TreeEntry {
  path: string;
  /** blob SHA。中身が同じなら同じ値になるので、取り直すかどうかの判断に使う。 */
  sha: string;
  size: number;
}

export interface TreeResult {
  entries: TreeEntry[];
  /** GitHub が一覧を途中で打ち切った（ファイルが非常に多い） */
  truncated: boolean;
}

export interface GitHubClient {
  getRepoInfo(repo: RepoName): Promise<RepoInfo>;
  /** 既定ブランチの最新コミットの SHA。 */
  getHeadCommit(repo: RepoName): Promise<string>;
  /** 指定コミット時点のファイルをテキストで取得する。maxBytes を超えたら too-large。 */
  getFileText(repo: RepoName, path: string, ref: string, maxBytes: number): Promise<string>;
  compareCommits(repo: RepoName, base: string, head: string): Promise<CompareResult>;
  /** 既定ブランチの最新のファイルを取得する。なければ null。 */
  getLatestFile(repo: RepoName, path: string, maxBytes: number): Promise<FileWithSha | null>;
  /**
   * 既定ブランチのファイルを作成・更新する（1コミット）。sha は更新前のファイルの SHA、新規作成なら null。
   * その間に他で書き換えられていたら conflict。返り値は新しい SHA。
   */
  putFile(repo: RepoName, path: string, text: string, message: string, sha: string | null): Promise<string>;
  /** 指定コミットのファイルの一覧（ディレクトリは含めない）。 */
  listTree(repo: RepoName, commit: string): Promise<TreeResult>;
  /** blob SHA でファイルの中身を取得する。maxBytes を超えたら too-large。 */
  getBlobText(repo: RepoName, sha: string, maxBytes: number): Promise<string>;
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

  async function request(path: string, accept: string, init: { method?: string; body?: string } = {}): Promise<Response> {
    let res: Response;
    const h = headers(accept) as Record<string, string>;
    if (init.body !== undefined) h["Content-Type"] = "application/json";
    try {
      res = await doFetch(`${API}${path}`, { method: init.method ?? "GET", headers: h, body: init.body, cache: "no-store", credentials: "omit" });
    } catch (err) {
      throw new GitHubError("network", `GitHub に接続できません: ${(err as Error).message}`);
    }
    if (res.ok) return res;
    throw toError(res, init.method === "PUT" ? "write" : "read");
  }

  function filePath(path: string): string {
    if (path.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
      throw new GitHubError("other", `不正なパスです: ${path}`);
    }
    return path.split("/").map(encodeURIComponent).join("/");
  }

  function repoPath(repo: RepoName): string {
    if (parseRepoName(repo) !== repo) throw new GitHubError("other", `不正なリポジトリ名です: ${repo}`);
    const [owner, name] = repo.split("/") as [string, string];
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  }

  return {
    async getRepoInfo(repo) {
      const res = await request(repoPath(repo), "application/vnd.github+json");
      const json = (await res.json()) as { private?: boolean; default_branch?: string; permissions?: { push?: boolean } };
      const canPush = typeof json.permissions?.push === "boolean" ? json.permissions.push : null;
      return { private: json.private === true, defaultBranch: json.default_branch ?? "main", canPush };
    },

    async getHeadCommit(repo) {
      const res = await request(`${repoPath(repo)}/commits/HEAD`, "application/vnd.github.sha");
      const sha = (await res.text()).trim();
      if (!SHA.test(sha)) throw new GitHubError("other", "コミットの SHA を取得できませんでした");
      return sha;
    },

    async getFileText(repo, path, ref, maxBytes) {
      if (!SHA.test(ref)) throw new GitHubError("other", `不正なコミットです: ${ref}`);
      const res = await request(`${repoPath(repo)}/contents/${filePath(path)}?ref=${ref}`, "application/vnd.github.raw+json");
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

    async getLatestFile(repo, path, maxBytes) {
      let res: Response;
      try {
        res = await request(`${repoPath(repo)}/contents/${filePath(path)}`, "application/vnd.github+json");
      } catch (err) {
        if (err instanceof GitHubError && err.kind === "not-found") return null;
        throw err;
      }
      // 本文は JSON に Base64 で入る（1 MB まで）。Base64 は元の約 4/3 倍なので、その分の余裕を見て読む。
      const json = JSON.parse(await readLimited(res, Math.ceil(maxBytes * 1.4) + 4096, path)) as {
        type?: string;
        sha?: string;
        size?: number;
        encoding?: string;
        content?: string;
      };
      if (json.type !== "file" || typeof json.sha !== "string") throw new GitHubError("other", `${path} はファイルではありません`);
      if ((json.size ?? 0) > maxBytes) throw new GitHubError("too-large", `${path} が大きすぎます（${json.size} バイト、上限 ${maxBytes}）`);
      if (json.encoding !== "base64" || typeof json.content !== "string") throw new GitHubError("too-large", `${path} の中身を取得できませんでした`);
      return { text: decodeBase64Utf8(json.content), sha: json.sha };
    },

    async listTree(repo, commit) {
      if (!SHA.test(commit)) throw new GitHubError("other", `不正なコミットです: ${commit}`);
      const res = await request(`${repoPath(repo)}/git/trees/${commit}?recursive=1`, "application/vnd.github+json");
      const json = (await res.json()) as { truncated?: boolean; tree?: Array<{ path?: string; type?: string; sha?: string; size?: number }> };
      const entries = (json.tree ?? [])
        .filter((t) => t.type === "blob" && typeof t.path === "string" && typeof t.sha === "string" && SHA.test(t.sha))
        .map((t) => ({ path: t.path!, sha: t.sha!, size: t.size ?? 0 }));
      return { entries, truncated: json.truncated === true };
    },

    async getBlobText(repo, sha, maxBytes) {
      if (!SHA.test(sha)) throw new GitHubError("other", `不正な SHA です: ${sha}`);
      const res = await request(`${repoPath(repo)}/git/blobs/${sha}`, "application/vnd.github.raw+json");
      return readLimited(res, maxBytes, `blob ${sha.slice(0, 7)}`);
    },

    async putFile(repo, path, text, message, sha) {
      const body = JSON.stringify({ message, content: encodeBase64Utf8(text), ...(sha ? { sha } : {}) });
      const res = await request(`${repoPath(repo)}/contents/${filePath(path)}`, "application/vnd.github+json", { method: "PUT", body });
      const json = (await res.json()) as { content?: { sha?: string } };
      if (typeof json.content?.sha !== "string") throw new GitHubError("other", "書き込んだファイルの SHA を取得できませんでした");
      return json.content.sha;
    },
  };
}

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function toError(res: Response, mode: "read" | "write" = "read"): GitHubError {
  const remaining = res.headers.get("x-ratelimit-remaining");
  if ((res.status === 403 || res.status === 429) && (remaining === "0" || res.status === 429)) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const resetAt = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000) : undefined;
    return new GitHubError("rate-limited", "GitHub API の利用回数の上限に達しました", res.status, resetAt);
  }
  if (res.status === 401) return new GitHubError("unauthorized", "アクセストークンが無効か、期限切れです", 401);
  if (res.status === 403) {
    const what = mode === "write" ? "書き込む" : "読む";
    return new GitHubError("unauthorized", `このリポジトリに${what}権限がありません（アクセストークンの権限を確かめてください）`, 403);
  }
  // 更新前の SHA が今のファイルと合わない（その間に他で書き換えられた）
  if (res.status === 409 || (mode === "write" && res.status === 422)) {
    return new GitHubError("conflict", "ファイルがその間に更新されていました", res.status);
  }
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
