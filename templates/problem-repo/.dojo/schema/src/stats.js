// 進捗の集計。週次総評の stats と、統合学習プラットフォームの集計で同じ規則を使う。
// fs を使わない純粋な関数だけを置き、ブラウザと Node の両方から使う。
import { isoWeekMonday } from "./checks.js";

/** YYYY-MM-DD に n 日足す。 */
export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 日付 YYYY-MM-DD が属する ISO 週 "YYYY-Www" を返す。 */
export function isoWeekOf(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const thursday = new Date(d);
  thursday.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / 86400000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** ISO 週の月曜〜日曜の7日を返す。存在しない週なら null。 */
export function weekDates(week) {
  const monday = isoWeekMonday(week);
  if (!monday) return null;
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** 理解度の平均は小数第2位までに丸める。 */
export function roundAverage(sum, count) {
  return count === 0 ? null : Math.round((sum / count) * 100) / 100;
}

/**
 * 週次総評の stats を計算する。
 * - totalSolved: 記録の件数（解けたかどうかに関係なく、解き直しも1件ずつ数える）
 * - activeDays: 記録が1件以上ある日数
 * - byLanguage / byTag: 記録の件数。0件の言語・タグは含めない。タグは1件の記録で各タグを1回数える
 * - averageUnderstanding: 理解度の平均（小数第2位まで）。記録がなければ null
 * @param {{ date: string, entries: any[] }[]} days その週の進捗ファイル（dailyCheck などは使わない）
 */
export function computeWeekStats(days) {
  const byLanguage = {};
  const byTag = {};
  let totalSolved = 0;
  let activeDays = 0;
  let understanding = 0;
  for (const day of days) {
    if (day.entries.length > 0) activeDays++;
    for (const e of day.entries) {
      totalSolved++;
      understanding += e.understanding;
      byLanguage[e.problem.language] = (byLanguage[e.problem.language] ?? 0) + 1;
      for (const tag of e.problem.tags) byTag[tag] = (byTag[tag] ?? 0) + 1;
    }
  }
  return { totalSolved, activeDays, byLanguage, byTag, averageUnderstanding: roundAverage(understanding, totalSolved) };
}

/**
 * 総評に書かれた stats と、計算した stats の違いを返す。空なら一致。
 * キーの順番は問わない。平均は ±0.01 まで許す（丸め方の違いを吸収する）。
 */
export function diffWeekStats(actual, expected) {
  const errors = [];
  for (const key of ["totalSolved", "activeDays"]) {
    if (actual[key] !== expected[key]) errors.push(`/stats/${key} is ${actual[key]} but should be ${expected[key]}`);
  }
  for (const key of ["byLanguage", "byTag"]) {
    const names = new Set([...Object.keys(actual[key]), ...Object.keys(expected[key])]);
    for (const name of names) {
      const a = actual[key][name] ?? 0;
      const e = expected[key][name] ?? 0;
      if (a !== e) errors.push(`/stats/${key}/${name} is ${a} but should be ${e}`);
    }
  }
  const a = actual.averageUnderstanding;
  const e = expected.averageUnderstanding;
  if ((a === null) !== (e === null) || (a !== null && Math.abs(a - e) > 0.01 + 1e-9)) {
    errors.push(`/stats/averageUnderstanding is ${a} but should be ${e}`);
  }
  return errors;
}

/** 提案問題の問数（count を省略した提案は1問）。 */
export function suggestedProblemCount(review) {
  return review.nextWeek.suggestedProblems.reduce((n, p) => n + (p.count ?? 1), 0);
}

/**
 * その日の目標に数える問題数。初めての挑戦（attempts が 1）の記録だけを、問題ごとに1つと数える。
 * 同じ問題の解き直し（再挑戦）は復習なので数えない。週ごとの集計や累計には数える。
 */
export function goalCount(entries) {
  return new Set(entries.filter((e) => e.attempts === 1).map((e) => `${e.problem.repository}|${e.problem.id}`)).size;
}

/** 1回の解答の記録を見分けるキー。道場のプッシュでも同じキーで重複を除く。 */
export function entryKey(e) {
  return `${e.problem.repository}|${e.problem.id}|${e.finishedAt}`;
}
