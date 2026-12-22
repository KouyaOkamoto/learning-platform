// プッシュ前後の記録をブラウザに置く。プッシュに失敗しても記録が消えないように、まずここに書く。
import type { ProgressEntry } from "../../shared/validation";
import { entryKey } from "./day";

export type Result = ProgressEntry["result"];

export interface LocalDay {
  timezone: string;
  entries: ProgressEntry[];
  /** 進捗管理リポジトリに入ったことを確かめた記録のキー（entryKey） */
  pushed: string[];
}

/** このブラウザで記録した分の、問題ごとのまとめ（ほかの端末の記録と合わせて、一覧の「未着手／途中／解答済み」と、何回目の挑戦かに使う）。 */
export interface ProblemStatus {
  attempts: number;
  solved: boolean;
  last: Result;
  lastAt: string;
}

export interface LocalProgress {
  days: Record<string, LocalDay>;
  status: Record<string, ProblemStatus>;
}

export const EMPTY: LocalProgress = { days: {}, status: {} };

/** プッシュ済みの日の記録を残しておく日数（それより古いものはブラウザから消す。問題ごとのまとめは残す）。 */
export const KEEP_PUSHED_DAYS = 30;

export const statusKey = (repository: string, id: string) => `${repository}/${id}`;

export function addEntry(state: LocalProgress, date: string, timezone: string, entry: ProgressEntry): LocalProgress {
  const day = state.days[date] ?? { timezone, entries: [], pushed: [] };
  const key = statusKey(entry.problem.repository, entry.problem.id);
  const prev = state.status[key];
  return {
    days: { ...state.days, [date]: { ...day, entries: [...day.entries, entry] } },
    status: {
      ...state.status,
      [key]: {
        attempts: (prev?.attempts ?? 0) + 1,
        solved: (prev?.solved ?? false) || entry.result === "solved",
        last: entry.result,
        lastAt: entry.finishedAt,
      },
    },
  };
}

export function markPushed(state: LocalProgress, date: string, keys: string[]): LocalProgress {
  const day = state.days[date];
  if (!day) return state;
  const pushed = [...new Set([...day.pushed, ...keys])];
  return { ...state, days: { ...state.days, [date]: { ...day, pushed } } };
}

export function pendingEntries(day: LocalDay): ProgressEntry[] {
  const pushed = new Set(day.pushed);
  return day.entries.filter((e) => !pushed.has(entryKey(e)));
}

/** プッシュ待ちの記録がある日（古い順）。 */
export function pendingDates(state: LocalProgress): string[] {
  return Object.keys(state.days)
    .filter((d) => pendingEntries(state.days[d]!).length > 0)
    .sort();
}

export function pendingCount(state: LocalProgress): number {
  return Object.values(state.days).reduce((n, d) => n + pendingEntries(d).length, 0);
}

/** プッシュ済みで古い日の記録をブラウザから消す。プッシュ待ちの記録は消さない。 */
export function prune(state: LocalProgress, today: string): LocalProgress {
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() - KEEP_PUSHED_DAYS);
  const cutoff = limit.toISOString().slice(0, 10);
  const days = Object.fromEntries(Object.entries(state.days).filter(([date, day]) => date >= cutoff || pendingEntries(day).length > 0));
  return Object.keys(days).length === Object.keys(state.days).length ? state : { ...state, days };
}
