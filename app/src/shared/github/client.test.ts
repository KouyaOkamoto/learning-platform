import { describe, expect, it, vi } from "vitest";
import { createGitHubClient, decodeBase64Utf8, encodeBase64Utf8, GitHubError } from "./client";
import { parseRepoName, type RepoName } from "./repository";

const SHA = "a".repeat(40);
const repo = "octo/dojo-problems" as RepoName;

function fakeFetch(handler: (url: string, init: RequestInit) => Response) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => handler(String(url), init ?? {}));
}

describe("parseRepoName", () => {
  it.each([
    ["octo/dojo", "octo/dojo"],
    ["  octo/dojo  ", "octo/dojo"],
    ["https://github.com/octo/dojo", "octo/dojo"],
    ["https://github.com/octo/dojo.git", "octo/dojo"],
    ["https://github.com/octo/dojo/tree/main", "octo/dojo"],
  ])("accepts %s", (input, out) => expect(parseRepoName(input)).toBe(out));
  it.each(["octo", "octo/dojo/extra", "../etc", "octo/..", "-octo/dojo", "octo/do jo", "https://evil.example/octo/dojo"])(
    "rejects %s",
    (input) => expect(parseRepoName(input)).toBeNull(),
  );
});

describe("createGitHubClient", () => {
  it("sends the token and API version, and never sends cookies", async () => {
    const f = fakeFetch(() => new Response(SHA));
    await createGitHubClient({ token: "t0k", fetch: f }).getHeadCommit(repo);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/octo/dojo-problems/commits/HEAD");
    expect(init!.headers).toMatchObject({ Authorization: "Bearer t0k", "X-GitHub-Api-Version": "2022-11-28" });
    expect(init!.credentials).toBe("omit");
  });

  it("omits Authorization without a token", async () => {
    const f = fakeFetch(() => new Response(SHA));
    await createGitHubClient({ fetch: f }).getHeadCommit(repo);
    expect(f.mock.calls[0]![1]!.headers).not.toHaveProperty("Authorization");
  });

  it("fetches a file at a fixed commit as raw text", async () => {
    const f = fakeFetch(() => new Response('{"a":1}'));
    const text = await createGitHubClient({ fetch: f }).getFileText(repo, "problems/java/x.json", SHA, 1000);
    expect(text).toBe('{"a":1}');
    expect(f.mock.calls[0]![0]).toBe(`https://api.github.com/repos/octo/dojo-problems/contents/problems/java/x.json?ref=${SHA}`);
  });

  it("refuses path traversal and non-SHA refs without calling the API", async () => {
    const f = fakeFetch(() => new Response(""));
    const c = createGitHubClient({ fetch: f });
    await expect(c.getFileText(repo, "problems/../secret", SHA, 10)).rejects.toThrow(/不正なパス/);
    await expect(c.getFileText(repo, "a.json", "main", 10)).rejects.toThrow(/不正なコミット/);
    expect(f).not.toHaveBeenCalled();
  });

  it("stops reading when the body exceeds the limit", async () => {
    const f = fakeFetch(() => new Response("x".repeat(5000)));
    await expect(createGitHubClient({ fetch: f }).getFileText(repo, "a.json", SHA, 100)).rejects.toMatchObject({
      kind: "too-large",
    });
  });

  it.each([
    [404, {}, "not-found"],
    [401, {}, "unauthorized"],
    [403, {}, "unauthorized"],
    [403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1900000000" }, "rate-limited"],
    [500, {}, "other"],
  ])("maps HTTP %i to %s", async (status, headers, kind) => {
    const f = fakeFetch(() => new Response("", { status, headers }));
    const err = await createGitHubClient({ fetch: f }).getHeadCommit(repo).catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.kind).toBe(kind);
    expect(err.message).not.toContain("t0k");
  });

  it("maps fetch failures to network errors", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createGitHubClient({ fetch: f }).getHeadCommit(repo)).rejects.toMatchObject({ kind: "network" });
  });

  it("reports compare results, including renames", async () => {
    const f = fakeFetch(() =>
      Response.json({ files: [{ filename: "a.json" }, { filename: "b.json", previous_filename: "old.json" }] }),
    );
    const r = await createGitHubClient({ fetch: f }).compareCommits(repo, SHA, "b".repeat(40));
    expect(r.changedPaths).toEqual(["a.json", "b.json", "old.json"]);
  });

  it("gives up on compare when too many files changed", async () => {
    const files = Array.from({ length: 300 }, (_, i) => ({ filename: `${i}.json` }));
    const f = fakeFetch(() => Response.json({ files }));
    const r = await createGitHubClient({ fetch: f }).compareCommits(repo, SHA, "b".repeat(40));
    expect(r.changedPaths).toBe(false);
  });
});

describe("progress files", () => {
  const text = '{"date":"2026-12-16","memo":"日本語も 😀"}\n';

  it("encodes and decodes UTF-8 as Base64", () => {
    expect(decodeBase64Utf8(encodeBase64Utf8(text))).toBe(text);
    expect(decodeBase64Utf8(encodeBase64Utf8(text).replace(/(.{10})/g, "$1\n"))).toBe(text); // GitHub は改行入りで返す
  });

  it("reads the latest file with its SHA, and null when it does not exist", async () => {
    const f = fakeFetch((url) =>
      url.endsWith("/progress/2026-12-16.json")
        ? Response.json({ type: "file", sha: "s1", size: 40, encoding: "base64", content: encodeBase64Utf8(text) })
        : new Response("", { status: 404 }),
    );
    const c = createGitHubClient({ fetch: f });
    expect(await c.getLatestFile(repo, "progress/2026-12-16.json", 1024)).toEqual({ text, sha: "s1" });
    expect(await c.getLatestFile(repo, "progress/2026-12-17.json", 1024)).toBeNull();
    expect(f.mock.calls[0]![0]).toBe("https://api.github.com/repos/octo/dojo-problems/contents/progress/2026-12-16.json");
  });

  it("rejects files over the size limit", async () => {
    const f = fakeFetch(() => Response.json({ type: "file", sha: "s1", size: 5000, encoding: "base64", content: "" }));
    await expect(createGitHubClient({ fetch: f }).getLatestFile(repo, "progress/x.json", 1024)).rejects.toMatchObject({ kind: "too-large" });
  });

  it("puts a file as Base64 with the previous SHA", async () => {
    const f = fakeFetch(() => Response.json({ content: { sha: "s2" } }));
    const sha = await createGitHubClient({ token: "t", fetch: f }).putFile(repo, "progress/2026-12-16.json", text, "msg", "s1");
    expect(sha).toBe("s2");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/octo/dojo-problems/contents/progress/2026-12-16.json");
    expect(init!.method).toBe("PUT");
    const body = JSON.parse(String(init!.body));
    expect(body).toEqual({ message: "msg", content: encodeBase64Utf8(text), sha: "s1" });
  });

  it("omits sha when creating a file", async () => {
    const f = fakeFetch(() => Response.json({ content: { sha: "s1" } }));
    await createGitHubClient({ fetch: f }).putFile(repo, "progress/a.json", "{}", "msg", null);
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).not.toHaveProperty("sha");
  });

  it.each([409, 422])("reports %s on write as a conflict", async (status) => {
    const f = fakeFetch(() => new Response("{}", { status }));
    await expect(createGitHubClient({ fetch: f }).putFile(repo, "progress/a.json", "{}", "m", "old")).rejects.toMatchObject({ kind: "conflict" });
  });

  it("explains a missing write permission", async () => {
    const f = fakeFetch(() => new Response("{}", { status: 403 }));
    await expect(createGitHubClient({ fetch: f }).putFile(repo, "progress/a.json", "{}", "m", null)).rejects.toThrow(/書き込む権限/);
  });

  it("refuses path traversal", async () => {
    await expect(createGitHubClient({ fetch: fakeFetch(() => new Response("")) }).putFile(repo, "../x.json", "{}", "m", null)).rejects.toThrow(/不正なパス/);
  });

  it("reads push permission from repository info", async () => {
    const f = fakeFetch(() => Response.json({ private: true, default_branch: "main", permissions: { push: true } }));
    expect(await createGitHubClient({ fetch: f }).getRepoInfo(repo)).toEqual({ private: true, defaultBranch: "main", canPush: true });
  });
});

describe("progress repository listing", () => {
  it("lists blobs of a commit and drops directories", async () => {
    const f = fakeFetch(() =>
      Response.json({
        truncated: false,
        tree: [
          { path: "progress", type: "tree", sha: "b".repeat(40) },
          { path: "progress/2026-12-17.json", type: "blob", sha: "c".repeat(40), size: 120 },
        ],
      }),
    );
    const r = await createGitHubClient({ fetch: f }).listTree(repo, SHA);
    expect(f.mock.calls[0]![0]).toBe(`https://api.github.com/repos/octo/dojo-problems/git/trees/${SHA}?recursive=1`);
    expect(r).toEqual({ truncated: false, entries: [{ path: "progress/2026-12-17.json", sha: "c".repeat(40), size: 120 }] });
  });

  it("reads a blob as raw text and refuses non-SHA ids", async () => {
    const f = fakeFetch(() => new Response('{"x":1}'));
    const c = createGitHubClient({ fetch: f });
    expect(await c.getBlobText(repo, "c".repeat(40), 100)).toBe('{"x":1}');
    expect(f.mock.calls[0]![0]).toBe(`https://api.github.com/repos/octo/dojo-problems/git/blobs/${"c".repeat(40)}`);
    expect(f.mock.calls[0]![1]!.headers).toMatchObject({ Accept: "application/vnd.github.raw+json" });
    await expect(c.listTree(repo, "main")).rejects.toThrow(/不正なコミット/);
    await expect(c.getBlobText(repo, "../x", 10)).rejects.toThrow(/不正な SHA/);
  });
});
