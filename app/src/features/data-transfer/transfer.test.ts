import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { DailyProgress, WeeklyReview } from "../../shared/validation";
import { mergeDays } from "../history";
import { buildExport, exportFileName, parseImport } from "./transfer";

const fixtureDir = join(__dirname, "../../../../tools/fixtures/progress-repo");
const read = <T,>(p: string) => JSON.parse(readFileSync(join(fixtureDir, p), "utf8")) as T;

const day = read<DailyProgress>("progress/2026-12-14.json");
const review = read<WeeklyReview>("reviews/2026-W50.json");
const settings = { progressRepo: "example-user/dojo-progress", problemRepos: ["example-user/dojo-problems"], dailyGoal: 3, timezone: "Asia/Tokyo" };
const now = new Date("2026-12-17T00:00:00Z");

describe("export / import", () => {
  it("書き出したものを読み戻せる。トークンは含めない", () => {
    const days = mergeDays({ [day.date]: day }, {}, 3, "Asia/Tokyo");
    const withToken = { ...settings, token: "github_pat_secret" } as typeof settings;
    const file = buildExport(days, [review], withToken, now);
    const text = JSON.stringify(file);
    expect(text).not.toContain("github_pat_secret");
    expect(Object.keys(file.settings).sort()).toEqual(["dailyGoal", "problemRepos", "progressRepo", "timezone"]);

    const back = parseImport(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.days).toBe(1);
    expect(back.reviews).toBe(1);
    expect(back.skipped).toEqual([]);
    expect(back.data.days[day.date]).toEqual(day);
    expect(back.data.reviews["2026-W50"]).toEqual(review);
  });

  it("記録も日次チェックもない日は書き出さない", () => {
    const days = mergeDays({}, { "2026-12-15": { timezone: "Asia/Tokyo", entries: [] } }, 3, "Asia/Tokyo");
    expect(buildExport(days, [], settings, now).progress).toEqual([]);
  });

  it("検証を通らない項目と重複は理由を添えて除く", () => {
    const text = JSON.stringify({
      format: "useclaude-dojo-export",
      version: 1,
      exportedAt: now.toISOString(),
      settings,
      progress: [day, day, { date: "2026-12-15" }],
      reviews: [{ ...review, week: "bad" }],
    });
    const result = parseImport(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.days).toBe(1);
    expect(result.reviews).toBe(0);
    expect(result.skipped).toHaveLength(3);
    expect(result.skipped[0]).toContain("同じ日付");
    expect(result.skipped[1]).toMatch(/^progress\/2026-12-15\.json: /);
  });

  it("形式の違うファイルは読まない", () => {
    expect(parseImport("not json").ok).toBe(false);
    expect(parseImport(JSON.stringify({ format: "other" })).ok).toBe(false);
    expect(parseImport(JSON.stringify({ format: "useclaude-dojo-export", version: 2, progress: [], reviews: [] })).ok).toBe(false);
  });

  it("ファイル名は日付入り", () => {
    expect(exportFileName(now)).toBe("dojo-export-2026-12-17.json");
  });
});
