import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import type { DailyProgress, ProgressEntry, WeeklyReview } from "../../shared/validation";
import { DecisionError, makeDecision, writeDecision } from "./decision";
import { mergeDays, mergeStatus, periodStats, ranked, streak, weeklyTotals } from "./stats";
import { syncHistory } from "./sync";

const repo = "example-user/dojo-progress" as RepoName;
const fixtureDir = join(__dirname, "../../../../tools/fixtures/progress-repo");
const C1 = "1".repeat(40);
const C2 = "2".repeat(40);
const sha = (text: string) => createHash("sha1").update(text).digest("hex");

function loadFixture(): Record<string, string> {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  return Object.fromEntries(
    walk(fixtureDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => [relative(fixtureDir, f), readFileSync(f, "utf8")]),
  );
}

/** コミットごとのファイルを持つ偽の GitHub。blob を読んだ回数と書き込みを記録する。 */
function fakeGitHub(commits: Record<string, Record<string, string>>, head: string | null) {
  const blobs = new Map<string, string>();
  for (const files of Object.values(commits)) for (const text of Object.values(files)) blobs.set(sha(text), text);
  const calls = { blobs: 0, puts: [] as Array<{ path: string; text: string; message: string; sha: string | null }> };
  let putConflicts = 0;
  const client: GitHubClient = {
    async getRepoInfo() {
      return { private: true, defaultBranch: "main", canPush: true };
    },
    async getHeadCommit() {
      if (head === null) throw new GitHubError("conflict", "Git Repository is empty.", 409);
      return head;
    },
    async getFileText() {
      throw new Error("not used");
    },
    async compareCommits() {
      throw new Error("not used");
    },
    async getLatestFile(_repo, path) {
      const text = commits[head!]?.[path];
      return text === undefined ? null : { text, sha: sha(text) };
    },
    async putFile(_repo, path, text, message, fileSha) {
      if (putConflicts > 0) {
        putConflicts--;
        throw new GitHubError("conflict", "sha does not match", 409);
      }
      calls.puts.push({ path, text, message, sha: fileSha });
      return sha(text);
    },
    async listTree(_repo, commit) {
      const files = commits[commit] ?? {};
      return { entries: Object.entries(files).map(([path, text]) => ({ path, sha: sha(text), size: text.length })), truncated: false };
    },
    async getBlobText(_repo, blobSha) {
      calls.blobs++;
      const text = blobs.get(blobSha);
      if (text === undefined) throw new GitHubError("not-found", "not found", 404);
      return text;
    },
  };
  return { client, calls, conflictNextPuts: (n: number) => (putConflicts = n) };
}

const now = () => new Date("2026-12-17T03:00:00Z");

describe("syncHistory", () => {
  it("progress/ と reviews/ を読み、ほかのファイルは無視する", async () => {
    const files = { ...loadFixture(), "README.json": "{}" };
    const { client, calls } = fakeGitHub({ [C1]: files }, C1);
    const { cache, fetched } = await syncHistory(client, repo, undefined, now);
    expect(Object.keys(cache.days).sort()).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]);
    expect(Object.keys(cache.reviews)).toEqual(["2026-W50"]);
    expect(cache.invalid).toEqual([]);
    expect(cache.commit).toBe(C1);
    expect(fetched).toBe(8);
    expect(calls.blobs).toBe(8);
  });

  it("空のリポジトリ（409）は空の履歴になる", async () => {
    const { client } = fakeGitHub({}, null);
    const { cache } = await syncHistory(client, repo, undefined, now);
    expect(cache.commit).toBeNull();
    expect(cache.days).toEqual({});
  });

  it("同じコミットなら何も読まず、変わったファイルだけ読み直す", async () => {
    const files = loadFixture();
    const day = JSON.parse(files["progress/2026-12-14.json"]!) as DailyProgress;
    const changed = { ...files, "progress/2026-12-14.json": JSON.stringify({ ...day, dailyGoal: 5 }) };
    const { client, calls } = fakeGitHub({ [C1]: files, [C2]: changed }, C1);
    const first = await syncHistory(client, repo, undefined, now);
    const again = await syncHistory(client, repo, first.cache, now);
    expect(again.fetched).toBe(0);

    const moved = fakeGitHub({ [C1]: files, [C2]: changed }, C2);
    const second = await syncHistory(moved.client, repo, first.cache, now);
    expect(second.fetched).toBe(1);
    expect(moved.calls.blobs).toBe(1);
    expect(second.cache.days["2026-12-14"]!.dailyGoal).toBe(5);
    expect(calls.blobs).toBe(8);
  });

  it("検証を通らないファイルは理由と一緒に invalid に入れ、次回も読み直さない", async () => {
    const base = loadFixture();
    const files: Record<string, string> = { ...base, "progress/2026-12-15.json": '{"schemaVersion":1}', "reviews/2026-W51.json": "not json" };
    const later = { ...files, "progress/2026-12-16.json": base["progress/2026-12-14.json"]!.replace(/2026-12-14/g, "2026-12-16") };
    const { client } = fakeGitHub({ [C1]: files, [C2]: later }, C1);
    const first = await syncHistory(client, repo, undefined, now);
    expect(first.cache.invalid.map((i) => i.path).sort()).toEqual(["progress/2026-12-15.json", "reviews/2026-W51.json"]);
    expect(first.cache.days["2026-12-15"]).toBeUndefined();

    const next = fakeGitHub({ [C1]: files, [C2]: later }, C2);
    const second = await syncHistory(next.client, repo, first.cache, now);
    expect(second.fetched).toBe(1);
    expect(second.cache.invalid).toHaveLength(2);
  });

  it("認証やレート制限のエラーは投げ直す", async () => {
    const { client } = fakeGitHub({ [C1]: loadFixture() }, C1);
    client.getBlobText = async () => {
      throw new GitHubError("rate-limited", "rate limited", 403);
    };
    await expect(syncHistory(client, repo, undefined, now)).rejects.toThrow("rate limited");
  });
});

function entry(date: string, id: string, over: Partial<ProgressEntry> = {}): ProgressEntry {
  const day = JSON.parse(loadFixture()["progress/2026-12-07.json"]!) as DailyProgress;
  const base = day.entries[0]!;
  return {
    ...base,
    problem: { ...base.problem, id },
    startedAt: `${date}T01:00:00Z`,
    finishedAt: `${date}T01:10:00Z`,
    ...over,
  };
}

function views(byDate: Record<string, ProgressEntry[]>) {
  const local = Object.fromEntries(Object.entries(byDate).map(([d, entries]) => [d, { timezone: "Asia/Tokyo", entries }]));
  return mergeDays({}, local, 3, "Asia/Tokyo");
}

describe("dashboard stats", () => {
  it("リモートとブラウザの記録を合わせ、同じ記録は1件にする", () => {
    const remote = JSON.parse(loadFixture()["progress/2026-12-14.json"]!) as DailyProgress;
    const pending = entry("2026-12-14", "java-new");
    const merged = mergeDays(
      { "2026-12-14": remote },
      { "2026-12-14": { timezone: "Asia/Tokyo", entries: [remote.entries[0]!, pending] }, "2026-12-15": { timezone: "Asia/Tokyo", entries: [pending] } },
      5,
      "UTC",
    );
    expect(merged["2026-12-14"]!.entries).toHaveLength(remote.entries.length + 1);
    expect(merged["2026-12-14"]!.dailyGoal).toBe(remote.dailyGoal);
    expect(merged["2026-12-15"]!.dailyGoal).toBe(5);
    expect(merged["2026-12-15"]!.timezone).toBe("Asia/Tokyo");
  });

  it("連続学習日数は、今日に記録がなければ昨日までで数える", () => {
    const days = views({ "2026-12-14": [entry("2026-12-14", "a")], "2026-12-15": [entry("2026-12-15", "b")], "2026-12-16": [entry("2026-12-16", "c")] });
    expect(streak(days, "2026-12-16")).toBe(3);
    expect(streak(days, "2026-12-17")).toBe(3);
    expect(streak(days, "2026-12-18")).toBe(0);
  });

  it("週ごとの合計は月曜始まりで、今週を最後にする", () => {
    const days = views({
      "2026-12-06": [entry("2026-12-06", "a")],
      "2026-12-07": [entry("2026-12-07", "b"), entry("2026-12-07", "c", { result: "partial" })],
      "2026-12-14": [entry("2026-12-14", "d")],
      "2026-12-17": [entry("2026-12-17", "e")],
    });
    const weeks = weeklyTotals(days, "2026-12-17", 3);
    expect(weeks.map((w) => [w.week, w.start, w.total, w.solved, w.activeDays])).toEqual([
      ["2026-W49", "2026-11-30", 1, 1, 1],
      ["2026-W50", "2026-12-07", 2, 1, 1],
      ["2026-W51", "2026-12-14", 2, 2, 2],
    ]);
  });

  it("期間の集計は今週・直近4週・すべてで範囲が変わる", () => {
    const days = views({
      "2026-10-01": [entry("2026-10-01", "a", { understanding: 1 })],
      "2026-11-23": [entry("2026-11-23", "b")],
      "2026-12-15": [entry("2026-12-15", "c", { understanding: 3 })],
    });
    expect(periodStats(days, "2026-12-17", "week").totalSolved).toBe(1);
    expect(periodStats(days, "2026-12-17", "4weeks").totalSolved).toBe(2);
    const all = periodStats(days, "2026-12-17", "all");
    expect(all.totalSolved).toBe(3);
    expect(all.averageUnderstanding).toBe(3);
  });

  it("件数の多い順、同数なら名前順に並べる", () => {
    expect(ranked({ b: 2, a: 2, c: 5 })).toEqual([
      ["c", 5],
      ["a", 2],
      ["b", 2],
    ]);
  });
});

describe("decision", () => {
  const at = new Date("2026-12-17T00:00:00Z");

  it("pending に戻すと decidedAt は null、メモは前後の空白を除く", () => {
    expect(makeDecision("pending", "  ", at)).toEqual({ status: "pending", decidedAt: null });
    expect(makeDecision("customized", " Python を多めに ", at)).toEqual({ status: "customized", decidedAt: at.toISOString(), note: "Python を多めに" });
  });

  it("decision だけを差し替えて書き込む", async () => {
    const files = loadFixture();
    const { client, calls } = fakeGitHub({ [C1]: files }, C1);
    const written = await writeDecision(client, repo, "2026-W50", makeDecision("accepted", "", at));
    expect(calls.puts).toHaveLength(1);
    expect(calls.puts[0]!.message).toBe("Review 2026-W50: accept");
    expect(calls.puts[0]!.sha).toBe(sha(files["reviews/2026-W50.json"]!));
    const before = JSON.parse(files["reviews/2026-W50.json"]!) as WeeklyReview;
    const after = JSON.parse(calls.puts[0]!.text) as WeeklyReview;
    expect({ ...after, decision: before.decision }).toEqual(before);
    expect(after.decision).toEqual({ status: "accepted", decidedAt: at.toISOString() });
    expect(written).toEqual(after);
  });

  it("衝突したら読み直して書き直す", async () => {
    const { client, calls, conflictNextPuts } = fakeGitHub({ [C1]: loadFixture() }, C1);
    conflictNextPuts(2);
    await writeDecision(client, repo, "2026-W50", makeDecision("customized", "易しめに", at));
    expect(calls.puts).toHaveLength(1);
    expect(calls.puts[0]!.message).toBe("Review 2026-W50: customize");
  });

  it("3回衝突したら諦める", async () => {
    const { client, conflictNextPuts } = fakeGitHub({ [C1]: loadFixture() }, C1);
    conflictNextPuts(3);
    await expect(writeDecision(client, repo, "2026-W50", makeDecision("accepted", "", at))).rejects.toThrow("sha does not match");
  });

  it("総評がない・壊れているときは書き込まない", async () => {
    const files = loadFixture();
    const { client, calls } = fakeGitHub({ [C1]: { ...files, "reviews/2026-W51.json": "{}" } }, C1);
    await expect(writeDecision(client, repo, "2026-W49", makeDecision("accepted", "", at))).rejects.toBeInstanceOf(DecisionError);
    await expect(writeDecision(client, repo, "2026-W51", makeDecision("accepted", "", at))).rejects.toBeInstanceOf(DecisionError);
    expect(calls.puts).toHaveLength(0);
  });
});

describe("mergeStatus", () => {
  const entry = (id: string, result: ProgressEntry["result"], finishedAt: string) =>
    ({ problem: { repository: "me/p", id }, result, finishedAt }) as ProgressEntry;
  const day = (date: string, entries: ProgressEntry[]) => ({ date, timezone: "Asia/Tokyo", dailyGoal: 3, entries, dailyCheck: null });

  it("ブラウザに記録がなくても、ほかの端末で解いた問題を解答済みにする", () => {
    // 解けた後の復習で解けなくても、解答済みのまま。日の並び順によらず最後の記録を last にする
    const days = {
      "2026-12-18": day("2026-12-18", [entry("a", "partial", "2026-12-18T01:00:00Z")]),
      "2026-12-17": day("2026-12-17", [entry("a", "solved", "2026-12-17T01:00:00Z"), entry("b", "unsolved", "2026-12-17T02:00:00Z")]),
    };
    expect(mergeStatus(days, {})).toEqual({
      "me/p/a": { attempts: 2, solved: true, last: "partial", lastAt: "2026-12-18T01:00:00Z" },
      "me/p/b": { attempts: 1, solved: false, last: "unsolved", lastAt: "2026-12-17T02:00:00Z" },
    });
  });

  it("ブラウザのまとめと重なる記録を二重に数えず、履歴にない問題も残す", () => {
    const days = { "2026-12-17": day("2026-12-17", [entry("a", "solved", "2026-12-17T01:00:00Z")]) };
    const old = { attempts: 2, solved: true, last: "solved", lastAt: "2026-10-01T00:00:00Z" } as const;
    const a = { attempts: 1, solved: true, last: "solved", lastAt: "2026-12-17T01:00:00Z" } as const;
    expect(mergeStatus(days, { "me/p/a": a, "me/p/old": old })).toEqual({ "me/p/a": a, "me/p/old": old });
  });
});
