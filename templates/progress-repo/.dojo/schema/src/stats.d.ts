// stats.js の型定義（TypeScript から使うため）。
export interface WeekStats {
  totalSolved: number;
  activeDays: number;
  byLanguage: Record<string, number>;
  byTag: Record<string, number>;
  averageUnderstanding: number | null;
}
interface EntryLike {
  problem: { repository: string; id: string; language: string; tags: string[] };
  understanding: number;
  finishedAt: string;
}
export declare function addDays(ymd: string, n: number): string;
export declare function isoWeekOf(ymd: string): string;
export declare function weekDates(week: string): string[] | null;
export declare function roundAverage(sum: number, count: number): number | null;
export declare function computeWeekStats(days: Array<{ date: string; entries: EntryLike[] }>): WeekStats;
export declare function diffWeekStats(actual: WeekStats, expected: WeekStats): string[];
export declare function suggestedProblemCount(review: { nextWeek: { suggestedProblems: Array<{ count?: number }> } }): number;
export declare function entryKey(e: { problem: { repository: string; id: string }; finishedAt: string }): string;
export declare function goalCount(entries: Array<{ problem: { repository: string; id: string }; attempts: number }>): number;
