// 集計の規則を確かめる。
import assert from "node:assert/strict";
import { computeWeekStats, diffWeekStats, goalCount, isoWeekOf, suggestedProblemCount, weekDates } from "../src/stats.js";

// ISO 週: 年をまたぐ週、53週ある年
assert.equal(isoWeekOf("2026-12-16"), "2026-W51");
assert.equal(isoWeekOf("2026-12-14"), "2026-W51");
assert.equal(isoWeekOf("2026-12-20"), "2026-W51");
assert.equal(isoWeekOf("2027-01-01"), "2026-W53");
assert.equal(isoWeekOf("2027-01-04"), "2027-W01");
assert.equal(isoWeekOf("2025-12-29"), "2026-W01");
assert.deepEqual(weekDates("2026-W53"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
assert.equal(weekDates("2025-W53"), null);
for (let d = new Date("2020-01-01T00:00:00Z"); d < new Date("2030-01-01T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
  const ymd = d.toISOString().slice(0, 10);
  assert.ok(weekDates(isoWeekOf(ymd)).includes(ymd), ymd);
}

const e = (language, tags, understanding) => ({ problem: { repository: "a/b", id: "x", language, tags }, understanding, finishedAt: "" });
const stats = computeWeekStats([
  { date: "2026-12-14", entries: [e("java", ["Stream API", "Collector"], 4), e("java", ["Stream API"], 3)] },
  { date: "2026-12-15", entries: [] },
  { date: "2026-12-16", entries: [e("python", ["辞書"], 4)] },
]);
assert.deepEqual(stats, {
  totalSolved: 3,
  activeDays: 2,
  byLanguage: { java: 2, python: 1 },
  byTag: { "Stream API": 2, Collector: 1, 辞書: 1 },
  averageUnderstanding: 3.67,
});
assert.deepEqual(computeWeekStats([]), { totalSolved: 0, activeDays: 0, byLanguage: {}, byTag: {}, averageUnderstanding: null });

assert.deepEqual(diffWeekStats({ ...stats, byTag: { 辞書: 1, Collector: 1, "Stream API": 2 }, averageUnderstanding: 3.666 }, stats), []);
assert.deepEqual(diffWeekStats({ ...stats, byLanguage: { java: 3 }, averageUnderstanding: 3.5 }, stats), [
  "/stats/byLanguage/java is 3 but should be 2",
  "/stats/byLanguage/python is 0 but should be 1",
  "/stats/averageUnderstanding is 3.5 but should be 3.67",
]);
assert.equal(suggestedProblemCount({ nextWeek: { suggestedProblems: [{ count: 3 }, {}] } }), 4);
console.log("stats tests passed");

// 目標に数えるのは初めての挑戦だけ。同じ問題は1つと数え、解き直しは数えない
const g = (id, attempts, repository = "a/b") => ({ problem: { repository, id }, attempts });
assert.equal(goalCount([]), 0);
assert.equal(goalCount([g("x", 1), g("x", 2), g("x", 3)]), 1);
assert.equal(goalCount([g("x", 1), g("y", 1), g("x", 1, "c/d")]), 3);
assert.equal(goalCount([g("x", 2), g("y", 4)]), 0);
assert.equal(goalCount([g("x", 1), g("x", 1)]), 1);
