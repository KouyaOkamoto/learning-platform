// 進捗管理リポジトリ（または JSON から読み込んだデータ）の記録と週次総評を、画面全体に配る。
// ブラウザにあるまだプッシュしていない記録も合わせて見せるので、プッシュ前でもダッシュボードに出る。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient, GitHubError, IS_DEMO, parseRepoName, type RepoName } from "../../shared/github";
import { openStore, type KeyValueStore } from "../../shared/storage";
import type { WeeklyReview } from "../../shared/validation";
import { statusKey, useProgress, type ProblemStatus } from "../progress";
import { effectiveTimezone, getSettings, useSettings } from "../settings";
import { DecisionError, makeDecision, writeDecision, type Decision } from "./decision";
import { mergeDays, mergeStatus, type DayView } from "./stats";
import { isCurrentHistory, syncHistory, type HistoryCache, type HistoryData, type InvalidFile } from "./sync";

const REPO_KEY = "repo";
const IMPORTED_KEY = "imported";

export type HistorySource = { kind: "repo"; repo: RepoName } | { kind: "imported"; importedAt: string } | { kind: "local" };

export interface ImportedHistory extends HistoryData {
  importedAt: string;
}

type StoredValue = HistoryCache | ImportedHistory;

interface HistoryValue {
  ready: boolean;
  source: HistorySource;
  /** 日付 → その日の記録（リポジトリとブラウザの記録を合わせたもの） */
  days: Record<string, DayView>;
  /** 問題ごとのまとめ（リポジトリとブラウザの記録を合わせたもの）。記録がなければ undefined */
  statusOf(repository: string, id: string): ProblemStatus | undefined;
  /** 新しい週から順 */
  reviews: WeeklyReview[];
  invalid: InvalidFile[];
  syncing: boolean;
  syncedAt: string | null;
  error: string | null;
  refresh(): Promise<void>;
  setDecision(week: string, status: Decision["status"], note: string): Promise<void>;
  /** JSON から読み込んだデータを置く（進捗管理リポジトリが未登録のときに表示する）。null で消す。 */
  setImported(data: ImportedHistory | null): Promise<void>;
  imported: ImportedHistory | null;
}

const Ctx = createContext<HistoryValue | null>(null);

export function HistoryProvider({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const { progress, push } = useProgress();
  const repo = settings.progressRepo ? parseRepoName(settings.progressRepo) : null;
  const [store, setStore] = useState<KeyValueStore<StoredValue> | null>(null);
  const [cache, setCache] = useState<HistoryCache | null>(null);
  const [imported, setImportedState] = useState<ImportedHistory | null>(null);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cacheRef = useRef<HistoryCache | null>(null);
  const running = useRef(false);

  useEffect(() => {
    let alive = true;
    void openStore<StoredValue>("history").then(async ({ store }) => {
      const [c, i] = await Promise.all([store.get(REPO_KEY), store.get(IMPORTED_KEY)]);
      if (!alive) return;
      setStore(store);
      cacheRef.current = (c as HistoryCache | undefined) ?? null;
      setCache(cacheRef.current);
      setImportedState((i as ImportedHistory | undefined) ?? null);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const s = getSettings();
    const target = s.progressRepo ? parseRepoName(s.progressRepo) : null;
    if (!target || !store || running.current) return;
    if (!IS_DEMO && !s.token) {
      setError("非公開の進捗管理リポジトリを読むには、アクセストークンが必要です。");
      return;
    }
    running.current = true;
    setSyncing(true);
    try {
      const prev = isCurrentHistory(cacheRef.current, target) ? cacheRef.current : undefined;
      const { cache: next } = await syncHistory(createClient({ token: s.token ?? undefined }), target, prev);
      cacheRef.current = next;
      setCache(next);
      setError(null);
      await store.set(REPO_KEY, next);
    } catch (err) {
      setError(describe(err));
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [store]);

  // 起動時・リポジトリやトークンを変えたとき・プッシュが終わったときに読み直す。
  const pushedAt = push.kind === "done" ? push.at : null;
  useEffect(() => {
    if (ready && repo) void refresh();
  }, [ready, repo, settings.token, pushedAt, refresh]);

  const setDecision = useCallback(
    async (week: string, status: Decision["status"], note: string) => {
      const s = getSettings();
      const target = s.progressRepo ? parseRepoName(s.progressRepo) : null;
      if (!target) throw new DecisionError("進捗管理リポジトリが未登録です");
      if (!IS_DEMO && !s.token) throw new DecisionError("採否を書き込むにはアクセストークンが必要です");
      const review = await writeDecision(createClient({ token: s.token ?? undefined }), target, week, makeDecision(status, note, new Date()));
      // すぐ画面に出す。リポジトリの読み直しは後で行う（SHA はそのときに更新される）。
      if (cacheRef.current && cacheRef.current.repo === target) {
        const next = { ...cacheRef.current, reviews: { ...cacheRef.current.reviews, [week]: review } };
        cacheRef.current = next;
        setCache(next);
      }
      void refresh();
    },
    [refresh],
  );

  const setImported = useCallback(
    async (data: ImportedHistory | null) => {
      setImportedState(data);
      if (!store) return;
      if (data) await store.set(IMPORTED_KEY, data);
      else await store.delete(IMPORTED_KEY);
    },
    [store],
  );

  const value = useMemo<HistoryValue>(() => {
    const repoCache = repo && isCurrentHistory(cache, repo) ? cache : null;
    const base: HistoryData = repoCache ?? (!repo && imported ? imported : { days: {}, reviews: {} });
    const source: HistorySource = repo ? { kind: "repo", repo } : imported ? { kind: "imported", importedAt: imported.importedAt } : { kind: "local" };
    const days = mergeDays(base.days, progress.days, settings.dailyGoal, effectiveTimezone(settings));
    const status = mergeStatus(days, progress.status);
    const reviews = Object.values(base.reviews).sort((a, b) => b.week.localeCompare(a.week));
    return {
      ready,
      source,
      days,
      statusOf: (repository, id) => status[statusKey(repository, id)],
      reviews,
      invalid: repoCache?.invalid ?? [],
      syncing,
      syncedAt: repoCache?.syncedAt ?? null,
      error: repo ? error : null,
      refresh,
      setDecision,
      setImported,
      imported,
    };
  }, [repo, cache, imported, progress.days, progress.status, settings, ready, syncing, error, refresh, setDecision, setImported]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useHistory(): HistoryValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("HistoryProvider is missing");
  return v;
}

function describe(err: unknown): string {
  if (err instanceof GitHubError) {
    if (err.kind === "not-found") return "進捗管理リポジトリが見つかりません。名前と、アクセストークンの対象リポジトリを確かめてください。";
    return err.message;
  }
  return `進捗管理リポジトリを読めませんでした: ${(err as Error).message}`;
}
