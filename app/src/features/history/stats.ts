// ダッシュボードの集計。週次総評の stats と同じ規則（packages/schema の stats.js）を使う。
import { addDays, computeWeekStats, entryKey, goalCount, isoWeekOf, weekDates, type WeekStats } from "@learning-platform/schema/stats";

export { goalCount };
import type { DailyProgress, ProgressEntry } from "../../shared/validation";
import { statusKey, type ProblemStatus } from "../progress";

export interface DayView {
  date: string;
  timezone: string;
  dailyGoal: number;
  entries: ProgressEntry[];
  dailyCheck: DailyProgress["dailyCheck"];
}

/**
 * 進捗管理リポジトリの日と、ブラウザにある（まだプッシュしていないものを含む）記録を合わせる。
 * 同じ記録は entryKey で1件にまとめる。目標問数はリポジトリのファイルの値、なければ今の設定。
 */
export function mergeDays(
  remote: Record<string, DailyProgress>,
  local: Record<string, { timezone: string; entries: ProgressEntry[] }>,
  dailyGoal: number,
  timezone: string,
): Record<string, DayView> {
  const out: Record<string, DayView> = {};
  for (const date of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const r = remote[date];
    const entries = [...(r?.entries ?? [])];
    const seen = new Set(entries.map(entryKey));
    for (const e of local[date]?.entries ?? []) {
      if (!seen.has(entryKey(e))) {
        entries.push(e);
        seen.add(entryKey(e));
      }
    }
    out[date] = { date, timezone: r?.timezone ?? local[date]?.timezone ?? timezone, dailyGoal: r?.dailyGoal ?? dailyGoal, entries, dailyCheck: r?.dailyCheck ?? null };
  }
  return out;
}

/**
 * 問題ごとのまとめ。days（ほかの端末の記録も含む）から数え、ブラウザに残したまとめと合わせる。
 * ブラウザのまとめも使うのは、進捗管理リポジトリを読めないときに、古くなって消した日の記録が抜けないようにするため。
 */
export function mergeStatus(days: Record<string, DayView>, local: Record<string, ProblemStatus>): Record<string, ProblemStatus> {
  const out: Record<string, ProblemStatus> = {};
  for (const { entries } of Object.values(days)) {
    for (const e of entries) {
      const key = statusKey(e.problem.repository, e.problem.id);
      out[key] = combine(out[key], { attempts: 1, solved: e.result === "solved", last: e.result, lastAt: e.finishedAt }, (a, b) => a + b);
    }
  }
  // 同じ記録が両方に入っているので、回数は足さずに多いほうを取る
  for (const [key, s] of Object.entries(local)) out[key] = combine(out[key], s, Math.max);
  return out;
}

function combine(a: ProblemStatus | undefined, b: ProblemStatus, attempts: (a: number, b: number) => number): ProblemStatus {
  if (!a) return b;
  const latest = Date.parse(b.lastAt) > Date.parse(a.lastAt) ? b : a;
  return { attempts: attempts(a.attempts, b.attempts), solved: a.solved || b.solved, last: latest.last, lastAt: latest.lastAt };
}

/** 連続学習日数。今日に記録がなければ昨日までで数える（今日はまだこれから解けるため）。 */
export function streak(days: Record<string, DayView>, today: string): number {
  const has = (d: string) => (days[d]?.entries.length ?? 0) > 0;
  let d = has(today) ? today : addDays(today, -1);
  let n = 0;
  while (has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export interface WeekTotal {
  week: string;
  start: string;
  total: number;
  solved: number;
  activeDays: number;
}

/** 今週を含む直近 count 週の解答数（古い順）。 */
export function weeklyTotals(days: Record<string, DayView>, today: string, count: number): WeekTotal[] {
  const out: WeekTotal[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const week = isoWeekOf(addDays(today, -7 * i));
    const dates = weekDates(week)!;
    const entries = dates.flatMap((d) => days[d]?.entries ?? []);
    out.push({
      week,
      start: dates[0]!,
      total: entries.length,
      solved: entries.filter((e) => e.result === "solved").length,
      activeDays: dates.filter((d) => (days[d]?.entries.length ?? 0) > 0).length,
    });
  }
  return out;
}

export type Period = "week" | "4weeks" | "all";

/** 期間の集計（今週・直近4週・すべて）。 */
export function periodStats(days: Record<string, DayView>, today: string, period: Period): WeekStats & { solved: number } {
  const from = period === "week" ? weekDates(isoWeekOf(today))![0]! : period === "4weeks" ? weekDates(isoWeekOf(addDays(today, -21)))![0]! : "";
  const selected = Object.values(days).filter((d) => d.date >= from && d.date <= today);
  const stats = computeWeekStats(selected);
  return { ...stats, solved: selected.reduce((n, d) => n + d.entries.filter((e) => e.result === "solved").length, 0) };
}

/** 件数の多い順（同数なら名前順）に並べた [名前, 件数]。 */
export function ranked(counts: Record<string, number>): Array<[string, number]> {
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"));
}
