// 進捗ファイル（progress/YYYY-MM-DD.json）を作るための純粋な関数。
import { validateData, type DailyProgress, type ProgressEntry } from "../../shared/validation";
import { entryKey, goalCount } from "@learning-platform/schema/stats";

export const MAX_ENTRIES_PER_DAY = 100;

/** タイムゾーンで見た日付（YYYY-MM-DD）。1日の区切りはそのタイムゾーンの0時。 */
export function localDate(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 使えるタイムゾーン名か。 */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return /^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(tz);
  } catch {
    return false;
  }
}

export function progressPath(date: string): string {
  return `progress/${date}.json`;
}

/**
 * 記録を見分けるキー。同じ問題を解き直しても、終えた時刻で区別する。
 * 進捗管理リポジトリの検証（記録が書き換えられていないか）と同じ規則を使う。
 */
export { entryKey };

export class MergeError extends Error {}

/**
 * リモートの進捗ファイルに、ブラウザの記録を足したものを作る。
 * - リモートにある記録（別の端末で記録したものなど）は消さず、書き換えもしない。
 * - 同じ記録（entryKey が同じ）は二重に足さない。
 * - AI の日次チェック欄は残す。ただし記録が増えて目標達成の判定が変わったら goalMet だけ直す
 *   （整合性チェックで goalMet は「初めて挑戦した問題の数」と目標から決まるため）。
 */
export function mergeDay(
  remote: DailyProgress | null,
  local: ProgressEntry[],
  meta: { date: string; timezone: string; dailyGoal: number; now: Date },
): { file: DailyProgress; added: number } {
  const base = remote?.entries ?? [];
  const seen = new Set(base.map(entryKey));
  const additions = local.filter((e) => !seen.has(entryKey(e)));
  const entries = [...base, ...additions].sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt));
  if (entries.length > MAX_ENTRIES_PER_DAY) {
    throw new MergeError(`1日の記録は ${MAX_ENTRIES_PER_DAY} 件までです（${meta.date} は ${entries.length} 件になります）`);
  }
  const dailyGoal = meta.dailyGoal;
  const dailyCheck = remote?.dailyCheck ? { ...remote.dailyCheck, goalMet: goalCount(entries) >= dailyGoal } : null;
  return {
    file: {
      schemaVersion: 1,
      date: meta.date,
      timezone: remote?.timezone ?? meta.timezone,
      dailyGoal,
      updatedAt: meta.now.toISOString(),
      entries,
      dailyCheck,
    },
    added: additions.length,
  };
}

/** 進捗ファイルの JSON。AI や人が読みやすいように整形し、末尾に改行を付ける。 */
export function serializeDay(file: DailyProgress): string {
  return JSON.stringify(file, null, 2) + "\n";
}

/**
 * 1件の記録が進捗ファイルに入れられるかを、記録する前に確かめる。
 * 検証を通らない記録をブラウザに保存すると、その日のプッシュがずっと失敗するため。
 */
export function validateEntry(entry: ProgressEntry, timezone: string): string[] {
  const date = localDate(new Date(entry.finishedAt), timezone);
  const { file } = mergeDay(null, [entry], { date, timezone, dailyGoal: 1, now: new Date(entry.finishedAt) });
  return validateData("progress", file, progressPath(date)).map((e) => e.replace(/^\/entries\/0/, ""));
}
