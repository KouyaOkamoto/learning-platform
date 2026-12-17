// 全進捗と総評を1つの JSON にまとめる／読み込む。アクセストークンは含めない。
import { validateData, type DailyProgress, type WeeklyReview } from "../../shared/validation";
import type { DayView, HistoryData } from "../history";

export const EXPORT_FORMAT = "useclaude-dojo-export";
/** 読み込むファイルの上限。進捗ファイル1つの上限（1MB）× 数十日分ほど。 */
export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

export interface ExportSettings {
  progressRepo: string | null;
  problemRepos: string[];
  dailyGoal: number;
  timezone: string | null;
}

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: 1;
  exportedAt: string;
  /** アクセストークンは含めない */
  settings: ExportSettings;
  progress: DailyProgress[];
  reviews: WeeklyReview[];
}

export function buildExport(days: Record<string, DayView>, reviews: WeeklyReview[], settings: ExportSettings, now: Date): ExportFile {
  const progress = Object.values(days)
    .filter((d) => d.entries.length > 0 || d.dailyCheck)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(
      (d): DailyProgress => ({
        schemaVersion: 1,
        date: d.date,
        timezone: d.timezone,
        dailyGoal: d.dailyGoal,
        entries: d.entries,
        dailyCheck: d.dailyCheck,
      }),
    );
  const { progressRepo, problemRepos, dailyGoal, timezone } = settings;
  return {
    format: EXPORT_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    settings: { progressRepo, problemRepos, dailyGoal, timezone },
    progress,
    reviews: [...reviews].sort((a, b) => a.week.localeCompare(b.week)),
  };
}

export type ImportResult =
  | { ok: true; data: HistoryData; days: number; reviews: number; skipped: string[] }
  | { ok: false; errors: string[] };

/**
 * エクスポートした JSON を読む。進捗と総評は1件ずつスキーマで検証し、通らないものは理由を添えて除く。
 * 設定は読み込まない（どの端末で使うかは人が決める）。
 */
export function parseImport(text: string): ImportResult {
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES) return { ok: false, errors: [`ファイルが大きすぎます（上限 ${IMPORT_MAX_BYTES / 1024 / 1024} MB）`] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return { ok: false, errors: [`JSON として読めません: ${(err as Error).message}`] };
  }
  const f = json as Partial<ExportFile> | null;
  if (!f || typeof f !== "object" || f.format !== EXPORT_FORMAT) return { ok: false, errors: ["道場からエクスポートしたファイルではありません"] };
  if (f.version !== 1) return { ok: false, errors: [`このバージョン（${String(f.version)}）のファイルは読めません`] };
  if (!Array.isArray(f.progress) || !Array.isArray(f.reviews)) return { ok: false, errors: ["progress と reviews がありません"] };

  const data: HistoryData = { days: {}, reviews: {} };
  const skipped: string[] = [];
  f.progress.forEach((p: unknown, i) => {
    const date = (p as { date?: unknown })?.date;
    const path = typeof date === "string" ? `progress/${date}.json` : `progress[${i}]`;
    const errors = validateData("progress", p, path);
    if (errors.length) skipped.push(`${path}: ${errors[0]}`);
    else if (data.days[(p as DailyProgress).date]) skipped.push(`${path}: 同じ日付が2回あります`);
    else data.days[(p as DailyProgress).date] = p as DailyProgress;
  });
  f.reviews.forEach((r: unknown, i) => {
    const week = (r as { week?: unknown })?.week;
    const path = typeof week === "string" ? `reviews/${week}.json` : `reviews[${i}]`;
    const errors = validateData("review", r, path);
    if (errors.length) skipped.push(`${path}: ${errors[0]}`);
    else if (data.reviews[(r as WeeklyReview).week]) skipped.push(`${path}: 同じ週が2回あります`);
    else data.reviews[(r as WeeklyReview).week] = r as WeeklyReview;
  });
  return { ok: true, data, days: Object.keys(data.days).length, reviews: Object.keys(data.reviews).length, skipped };
}

export function exportFileName(now: Date): string {
  return `dojo-export-${now.toISOString().slice(0, 10)}.json`;
}
