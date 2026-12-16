import { describe, expect, it } from "vitest";
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import { validateData, type DailyProgress, type ProgressEntry } from "../../shared/validation";
import { entryKey, isValidTimezone, localDate, mergeDay, MergeError, serializeDay } from "./day";
import { addEntry, EMPTY, markPushed, pendingCount, pendingDates, prune } from "./local";
import { pushDay, PushError } from "./push";

const repo = "me/dojo-progress" as RepoName;
const entry = (id: string, finishedAt: string, result: ProgressEntry["result"] = "solved"): ProgressEntry => ({
  problem: { repository: "me/dojo-problems", id, language: "java", title: `問題 ${id}`, difficulty: 2, tags: ["Stream API"], commit: "a".repeat(40) },
  gradingType: "self",
  result,
  attempts: 1,
  durationSeconds: 600,
  hintsUsed: 0,
  understanding: 4,
  files: [{ name: "Main.java", code: "class Main {}" }],
  memo: "",
  startedAt: "2026-12-16T00:50:00.000Z",
  finishedAt,
});
const meta = { date: "2026-12-16", timezone: "Asia/Tokyo", dailyGoal: 2, now: new Date("2026-12-16T03:00:00Z") };

describe("localDate", () => {
  it("uses midnight of the given time zone as the day boundary", () => {
    const t = new Date("2026-12-16T15:30:00Z"); // 東京では 12/17 0:30
    expect(localDate(t, "Asia/Tokyo")).toBe("2026-12-17");
    expect(localDate(t, "UTC")).toBe("2026-12-16");
    expect(localDate(t, "America/Los_Angeles")).toBe("2026-12-16");
  });
  it("validates time zone names", () => {
    expect(isValidTimezone("Asia/Tokyo")).toBe(true);
    expect(isValidTimezone("UTC")).toBe(true);
    expect(isValidTimezone("Mars/Base")).toBe(false);
  });
});

describe("mergeDay", () => {
  it("creates a valid file from local entries", () => {
    const { file, added } = mergeDay(null, [entry("p1", "2026-12-16T01:00:00.000Z")], meta);
    expect(added).toBe(1);
    expect(validateData("progress", file, "progress/2026-12-16.json")).toEqual([]);
    expect(serializeDay(file).endsWith("}\n")).toBe(true);
  });

  it("keeps remote entries, adds only new ones, and sorts by finish time", () => {
    const remote = mergeDay(null, [entry("p2", "2026-12-16T02:00:00.000Z")], meta).file;
    const local = [entry("p2", "2026-12-16T02:00:00.000Z"), entry("p1", "2026-12-16T01:00:00.000Z")];
    const { file, added } = mergeDay(remote, local, meta);
    expect(added).toBe(1);
    expect(file.entries.map((e) => e.problem.id)).toEqual(["p1", "p2"]);
  });

  it("keeps the AI daily check but corrects goalMet when entries are added", () => {
    const remote: DailyProgress = {
      ...mergeDay(null, [entry("p1", "2026-12-16T01:00:00.000Z")], meta).file,
      dailyCheck: { checkedAt: "2026-12-16T12:00:00Z", checkedBy: "claude-code", goalMet: false, comment: "あと1問" },
    };
    const { file } = mergeDay(remote, [entry("p2", "2026-12-16T13:00:00.000Z")], meta);
    expect(file.dailyCheck).toMatchObject({ checkedBy: "claude-code", comment: "あと1問", goalMet: true });
    expect(validateData("progress", file, "progress/2026-12-16.json")).toEqual([]);
  });

  it("keeps the time zone of an existing file", () => {
    const remote = { ...mergeDay(null, [], meta).file, timezone: "UTC" };
    expect(mergeDay(remote, [entry("p1", "2026-12-16T01:00:00.000Z")], meta).file.timezone).toBe("UTC");
  });

  it("refuses more than 100 entries a day", () => {
    const many = Array.from({ length: 101 }, (_, i) => entry(`p${i}`, new Date(Date.UTC(2026, 11, 16, 0, 0, i)).toISOString()));
    expect(() => mergeDay(null, many, meta)).toThrow(MergeError);
  });
});

describe("local progress", () => {
  it("tracks pending entries per day and problem status", () => {
    let s = addEntry(EMPTY, "2026-12-16", "Asia/Tokyo", entry("p1", "2026-12-16T01:00:00.000Z", "partial"));
    s = addEntry(s, "2026-12-16", "Asia/Tokyo", entry("p1", "2026-12-16T02:00:00.000Z", "solved"));
    s = addEntry(s, "2026-12-17", "Asia/Tokyo", entry("p2", "2026-12-17T01:00:00.000Z", "unsolved"));
    expect(pendingCount(s)).toBe(3);
    expect(pendingDates(s)).toEqual(["2026-12-16", "2026-12-17"]);
    expect(s.status["me/dojo-problems/p1"]).toMatchObject({ attempts: 2, solved: true, last: "solved" });
    expect(s.status["me/dojo-problems/p2"]).toMatchObject({ attempts: 1, solved: false });

    s = markPushed(s, "2026-12-16", s.days["2026-12-16"]!.entries.map(entryKey));
    expect(pendingDates(s)).toEqual(["2026-12-17"]);
  });

  it("prunes only old days that are fully pushed", () => {
    let s = addEntry(EMPTY, "2026-10-01", "UTC", entry("old", "2026-10-01T01:00:00.000Z"));
    s = addEntry(s, "2026-10-02", "UTC", entry("old-pending", "2026-10-02T01:00:00.000Z"));
    s = markPushed(s, "2026-10-01", s.days["2026-10-01"]!.entries.map(entryKey));
    const pruned = prune(s, "2026-12-16");
    expect(Object.keys(pruned.days)).toEqual(["2026-10-02"]);
    expect(pruned.status["me/dojo-problems/old"]).toBeDefined(); // まとめは残す
  });
});

/** 進捗管理リポジトリの偽物。write の前に横から書き換えることもできる。 */
function fakeRepo(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial).map(([p, text], i) => [p, { text, sha: `s${i}` }]));
  let n = 100;
  const puts: string[] = [];
  let interfere: (() => void) | null = null;
  const client = {
    async getLatestFile(_r: RepoName, path: string) {
      return files.get(path) ?? null;
    },
    async putFile(_r: RepoName, path: string, text: string, message: string, sha: string | null) {
      if (interfere) {
        const f = interfere;
        interfere = null;
        f();
      }
      if ((files.get(path)?.sha ?? null) !== sha) throw new GitHubError("conflict", "conflict", 409);
      files.set(path, { text, sha: `s${n++}` });
      puts.push(message);
      return `s${n}`;
    },
  } as unknown as GitHubClient;
  return { client, files, puts, interfereOnce: (f: () => void) => (interfere = f) };
}

describe("pushDay", () => {
  const day = (entries: ProgressEntry[]) => ({ timezone: "Asia/Tokyo", entries, pushed: [] });
  const now = () => new Date("2026-12-16T03:00:00Z");

  it("creates the day file", async () => {
    const r = fakeRepo();
    const res = await pushDay(r.client, repo, "2026-12-16", day([entry("p1", "2026-12-16T01:00:00.000Z")]), 3, now);
    expect(res.added).toBe(1);
    expect(r.puts).toEqual(["Record progress 2026-12-16 (+1)"]);
    const saved = JSON.parse(r.files.get("progress/2026-12-16.json")!.text) as DailyProgress;
    expect(saved.entries).toHaveLength(1);
    expect(saved.dailyGoal).toBe(3);
  });

  it("does not write when everything is already there", async () => {
    const e = entry("p1", "2026-12-16T01:00:00.000Z");
    const r = fakeRepo({ "progress/2026-12-16.json": serializeDay(mergeDay(null, [e], meta).file) });
    const res = await pushDay(r.client, repo, "2026-12-16", day([e]), 3, now);
    expect(res).toEqual({ pushedKeys: [entryKey(e)], added: 0 });
    expect(r.puts).toEqual([]);
  });

  it("re-reads and merges when another device wrote in between", async () => {
    const r = fakeRepo();
    const other = entry("from-phone", "2026-12-16T00:55:00.000Z");
    r.interfereOnce(() => r.files.set("progress/2026-12-16.json", { text: serializeDay(mergeDay(null, [other], meta).file), sha: "other" }));
    await pushDay(r.client, repo, "2026-12-16", day([entry("p1", "2026-12-16T01:00:00.000Z")]), 3, now);
    const saved = JSON.parse(r.files.get("progress/2026-12-16.json")!.text) as DailyProgress;
    expect(saved.entries.map((e) => e.problem.id)).toEqual(["from-phone", "p1"]);
  });

  it("refuses to overwrite a remote file that fails validation", async () => {
    const r = fakeRepo({ "progress/2026-12-16.json": '{"schemaVersion": 1}' });
    await expect(pushDay(r.client, repo, "2026-12-16", day([entry("p1", "2026-12-16T01:00:00.000Z")]), 3, now)).rejects.toThrow(PushError);
    expect(r.puts).toEqual([]);
  });

  it("refuses entries that fail validation", async () => {
    const r = fakeRepo();
    const bad = { ...entry("p1", "2026-12-16T01:00:00.000Z"), understanding: 9 };
    await expect(pushDay(r.client, repo, "2026-12-16", day([bad]), 3, now)).rejects.toThrow(/検証を通りません/);
  });
});
