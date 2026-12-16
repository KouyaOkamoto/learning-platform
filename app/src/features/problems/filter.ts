import type { CatalogItem } from "../problem-sources";

/** 未着手（記録なし）／途中（記録はあるが解けたことがない）／解答済み（解けたことがある） */
export type SolveStatus = "new" | "trying" | "solved";

/** 問題ごとの記録のまとめを引く関数（このブラウザで記録したもの）。 */
export type StatusLookup = (repo: string, id: string) => { attempts: number; solved: boolean } | undefined;

export function solveStatus(lookup: StatusLookup, repo: string, id: string): SolveStatus {
  const s = lookup(repo, id);
  return !s || s.attempts === 0 ? "new" : s.solved ? "solved" : "trying";
}

export interface ProblemFilter {
  difficulties: number[]; // 空ならすべて
  tag: string | null;
  query: string;
  status: SolveStatus | null; // null ならすべて
}

export const EMPTY_FILTER: ProblemFilter = { difficulties: [], tag: null, query: "", status: null };

export function applyFilter(items: CatalogItem[], f: ProblemFilter, lookup: StatusLookup = () => undefined): CatalogItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(({ repo, problem: p }) => {
    if (f.status && solveStatus(lookup, repo, p.id) !== f.status) return false;
    if (f.difficulties.length && !f.difficulties.includes(p.difficulty)) return false;
    if (f.tag && !p.tags.includes(f.tag)) return false;
    if (q && !p.title.toLowerCase().includes(q) && !p.tags.some((t) => t.toLowerCase().includes(q))) return false;
    return true;
  });
}

/** タグを出現回数の多い順に返す。 */
export function collectTags(items: CatalogItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const { problem } of items) for (const t of problem.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "ja"));
}
