import type { CatalogItem } from "../problem-sources";

export interface ProblemFilter {
  difficulties: number[]; // 空ならすべて
  tag: string | null;
  query: string;
}

export const EMPTY_FILTER: ProblemFilter = { difficulties: [], tag: null, query: "" };

export function applyFilter(items: CatalogItem[], f: ProblemFilter): CatalogItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(({ problem: p }) => {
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
