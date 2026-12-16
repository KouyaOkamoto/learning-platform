// 道場の画面から使う、取り込み済みの問題の一覧。
import { useMemo } from "react";
import type { RepoName } from "../../shared/github";
import type { Language, Problem } from "../../shared/validation";
import { useProblemSources } from "./ProblemSourcesProvider";

export interface CatalogItem {
  repo: RepoName;
  commit: string;
  problem: Problem;
}

export function useProblemCatalog(language: Language): CatalogItem[] {
  const { repos } = useProblemSources();
  return useMemo(
    () =>
      repos.flatMap(({ repo, cache }) =>
        cache ? cache.problems.filter((p) => p.language === language).map((problem) => ({ repo, commit: cache.commit, problem })) : [],
      ),
    [repos, language],
  );
}

export function useCatalogItem(repo: string, id: string): CatalogItem | undefined {
  const { repos } = useProblemSources();
  return useMemo(() => {
    const state = repos.find((r) => r.repo === repo);
    const problem = state?.cache?.problems.find((p) => p.id === id);
    return state?.cache && problem ? { repo: state.repo, commit: state.cache.commit, problem } : undefined;
  }, [repos, repo, id]);
}
