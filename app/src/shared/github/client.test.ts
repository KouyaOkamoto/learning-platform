import { describe, expect, it, vi } from "vitest";
import { createGitHubClient, GitHubError } from "./client";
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
