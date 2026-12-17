import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import { isCurrentCache, SyncError, syncRepository, type RepoCache } from "./sync";

const repo = "example-user/dojo-problems" as RepoName;
const fixtureDir = join(__dirname, "../../../../tools/fixtures/problem-repo");
const C1 = "1".repeat(40);
const C2 = "2".repeat(40);

function loadFixture(): Record<string, string> {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  return Object.fromEntries(
    walk(fixtureDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => [relative(fixtureDir, f), readFileSync(f, "utf8")]),
  );
}

/** コミットごとのファイル一覧を持つ偽の GitHub。呼ばれた回数も数える。 */
function fakeGitHub(commits: Record<string, Record<string, string>>, head: string) {
  const calls = { files: [] as string[], compare: 0 };
  const client: GitHubClient = {
    async getRepoInfo() {
      return { private: false, defaultBranch: "main", canPush: null };
    },
    async getHeadCommit() {
      return head;
    },
    async getFileText(_repo, path, ref, maxBytes) {
      calls.files.push(path);
      const text = commits[ref]?.[path];
      if (text === undefined) throw new GitHubError("not-found", "not found", 404);
      if (text.length > maxBytes) throw new GitHubError("too-large", "too large");
      return text;
    },
    async compareCommits(_repo, base, headSha) {
      calls.compare++;
      const a = commits[base] ?? {};
      const b = commits[headSha] ?? {};
      const paths = new Set([...Object.keys(a), ...Object.keys(b)]);
      return { changedPaths: [...paths].filter((p) => a[p] !== b[p]) };
    },
    async getLatestFile() {
      throw new Error("not used");
    },
    async putFile() {
      throw new Error("not used");
    },
    async listTree() {
      throw new Error("not used");
    },
    async getBlobText() {
      throw new Error("not used");
    },
  };
  return { client, calls };
}

const fixedNow = () => new Date("2026-12-16T09:00:00Z");

describe("syncRepository", () => {
  it("imports every valid problem in manifest order", async () => {
    const { client } = fakeGitHub({ [C1]: loadFixture() }, C1);
    const { cache, fetched } = await syncRepository(client, repo, undefined, fixedNow);
    expect(cache.commit).toBe(C1);
    expect(cache.problems.map((p) => p.id)).toEqual([
      "java-stream-word-count",
      "java-stream-average-by-dept",
      "java-stream-refactor-loop",
      "python-dict-word-freq",
      "c-reverse-array",
      "cpp-word-count",
      "csharp-sum-of-evens",
      "javascript-array-chunk",
    ]);
    expect(cache.invalid).toEqual([]);
    expect(cache.warnings).toEqual([]);
    expect(fetched).toBe(8);
  });

  it("excludes invalid problems with reasons and keeps the rest", async () => {
    const files = loadFixture();
    const broken = JSON.parse(files["problems/java/java-stream-word-count.json"]!);
    broken.difficulty = 9;
    files["problems/java/java-stream-word-count.json"] = JSON.stringify(broken);
    delete files["problems/c/c-reverse-array.json"];
    const { client } = fakeGitHub({ [C1]: files }, C1);
    const { cache } = await syncRepository(client, repo, undefined, fixedNow);
    expect(cache.problems).toHaveLength(6);
    expect(cache.invalid).toEqual([
      { path: "problems/java/java-stream-word-count.json", id: "java-stream-word-count", errors: ["/difficulty must be <= 5"] },
      { path: "problems/c/c-reverse-array.json", id: "c-reverse-array", errors: ["manifest にあるファイルが見つかりません"] },
    ]);
  });

  it("excludes problems whose file disagrees with the manifest", async () => {
    const files = loadFixture();
    const p = JSON.parse(files["problems/python/python-dict-word-freq.json"]!);
    p.title = "別のタイトル";
    files["problems/python/python-dict-word-freq.json"] = JSON.stringify(p);
    const { client } = fakeGitHub({ [C1]: files }, C1);
    const { cache } = await syncRepository(client, repo, undefined, fixedNow);
    expect(cache.invalid[0]!.errors[0]).toMatch(/manifest title .* differs/);
  });

  it("does nothing but update checkedAt when the commit is unchanged", async () => {
    const { client, calls } = fakeGitHub({ [C1]: loadFixture() }, C1);
    const first = await syncRepository(client, repo, undefined, fixedNow);
    calls.files.length = 0;
    const later = () => new Date("2026-12-16T10:00:00Z");
    const second = await syncRepository(client, repo, first.cache, later);
    expect(calls.files).toEqual([]);
    expect(second.cache.checkedAt).toBe("2026-12-16T10:00:00.000Z");
    expect(second.cache.syncedAt).toBe(first.cache.syncedAt);
  });

  it("refetches everything when the cache was made under older validation rules", async () => {
    const { client, calls } = fakeGitHub({ [C1]: loadFixture() }, C1);
    const first = await syncRepository(client, repo, undefined, fixedNow);
    expect(isCurrentCache(first.cache)).toBe(true);
    // 前の版のアプリが保存したキャッシュ（同じコミットだが、問題が古い形）
    const stale = { ...first.cache, schema: "old-rules", problems: first.cache.problems.map(({ files: _, ...rest }) => rest) } as unknown as RepoCache;
    expect(isCurrentCache(stale)).toBe(false);
    expect(isCurrentCache({ ...first.cache, schema: undefined } as unknown as RepoCache)).toBe(false);
    calls.files.length = 0;
    const second = await syncRepository(client, repo, stale, fixedNow);
    expect(calls.files).toHaveLength(9);
    expect(second.cache.problems.every((p) => Array.isArray(p.files))).toBe(true);
    expect(isCurrentCache(second.cache)).toBe(true);
  });

  it("refetches only changed problems on a new commit", async () => {
    const v1 = loadFixture();
    const v2 = { ...v1 };
    const p = JSON.parse(v2["problems/java/java-stream-word-count.json"]!);
    p.hints.push("追加のヒント");
    v2["problems/java/java-stream-word-count.json"] = JSON.stringify(p);
    const { client, calls } = fakeGitHub({ [C1]: v1, [C2]: v2 }, C1);
    const first = await syncRepository(client, repo, undefined, fixedNow);

    const { client: client2, calls: calls2 } = fakeGitHub({ [C1]: v1, [C2]: v2 }, C2);
    const second = await syncRepository(client2, repo, first.cache, fixedNow);
    expect(calls.files).toHaveLength(9);
    expect(calls2.files).toEqual(["dojo-manifest.json", "problems/java/java-stream-word-count.json"]);
    expect(second.cache.problems.find((x) => x.id === "java-stream-word-count")!.hints).toContain("追加のヒント");
    expect(second.cache.problems).toHaveLength(8);
  });

  it("warns when manifest.repository names another repository", async () => {
    const files = loadFixture();
    const m = JSON.parse(files["dojo-manifest.json"]!);
    m.repository = "someone/else";
    files["dojo-manifest.json"] = JSON.stringify(m);
    const { client } = fakeGitHub({ [C1]: files }, C1);
    const { cache } = await syncRepository(client, repo, undefined, fixedNow);
    expect(cache.warnings[0]).toMatch(/someone\/else/);
  });

  it("fails with details when the manifest is missing or invalid", async () => {
    const { client } = fakeGitHub({ [C1]: {} }, C1);
    await expect(syncRepository(client, repo, undefined)).rejects.toBeInstanceOf(SyncError);

    const files = loadFixture();
    files["dojo-manifest.json"] = JSON.stringify({ schemaVersion: 1, repository: "a/b", problems: [{ id: "x" }] });
    const { client: c2 } = fakeGitHub({ [C1]: files }, C1);
    const err = await syncRepository(c2, repo, undefined).catch((e) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect(err.details.length).toBeGreaterThan(0);
  });

  it("aborts without a partial cache on rate limiting", async () => {
    const { client } = fakeGitHub({ [C1]: loadFixture() }, C1);
    const limited: GitHubClient = {
      ...client,
      async getFileText(r, path, ref, max) {
        if (path.startsWith("problems/")) throw new GitHubError("rate-limited", "limit", 403);
        return client.getFileText(r, path, ref, max);
      },
    };
    await expect(syncRepository(limited, repo, undefined)).rejects.toMatchObject({ kind: "rate-limited" });
  });
});
