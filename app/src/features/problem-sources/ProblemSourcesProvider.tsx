// 登録した問題リポジトリと、その問題キャッシュを管理する。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient, DEMO_REPO, GitHubError, IS_DEMO, parseRepoName, type RepoName } from "../../shared/github";
import { openStore, readLocal, writeLocal, type KeyValueStore } from "../../shared/storage";
import { getSettings } from "../settings";
import { isCurrentCache, SyncError, syncRepository, type RepoCache } from "./sync";

const REPOS_KEY = "problemRepos";
/** 前回の確認からこの時間が過ぎていれば、起動時に更新を確かめる。 */
const AUTO_CHECK_AFTER_MS = 10 * 60 * 1000;

export interface RepoState {
  repo: RepoName;
  cache?: RepoCache;
  syncing: boolean;
  error?: { message: string; details: string[] };
}

interface ProblemSourcesValue {
  ready: boolean;
  /** キャッシュをブラウザに保存できているか */
  persistent: boolean;
  repos: RepoState[];
  addRepo(input: string): { ok: true; repo: RepoName } | { ok: false; error: string };
  removeRepo(repo: RepoName): void;
  syncRepo(repo: RepoName): Promise<void>;
  syncAll(): Promise<void>;
}

const Ctx = createContext<ProblemSourcesValue | null>(null);

export function ProblemSourcesProvider({ children }: { children: ReactNode }) {
  const [repoNames, setRepoNames] = useState<RepoName[]>(() => {
    const saved = readLocal<string[]>(REPOS_KEY, []).flatMap((r) => parseRepoName(r) ?? []);
    // デモ用ビルドでは、記入例のリポジトリを最初から登録しておく。
    return IS_DEMO && saved.length === 0 ? [DEMO_REPO] : saved;
  });
  const [caches, setCaches] = useState<Record<string, RepoCache>>({});
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, RepoState["error"]>>({});
  const [ready, setReady] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const storeRef = useRef<KeyValueStore<RepoCache> | null>(null);
  const cachesRef = useRef(caches);
  cachesRef.current = caches;

  const syncRepo = useCallback(async (repo: RepoName) => {
    const store = storeRef.current;
    if (!store) return;
    setSyncing((s) => ({ ...s, [repo]: true }));
    try {
      const client = createClient({ token: getSettings().token ?? undefined });
      const { cache } = await syncRepository(client, repo, cachesRef.current[repo]);
      await store.set(repo, cache);
      setCaches((c) => ({ ...c, [repo]: cache }));
      setErrors((e) => ({ ...e, [repo]: undefined }));
    } catch (err) {
      setErrors((e) => ({ ...e, [repo]: describeError(err) }));
    } finally {
      setSyncing((s) => ({ ...s, [repo]: false }));
    }
  }, []);

  // 起動時: キャッシュを読み、古いものは更新を確かめる。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { store, persistent } = await openStore<RepoCache>("problem-cache");
      if (cancelled) return;
      storeRef.current = store;
      setPersistent(persistent);
      const loaded: Record<string, RepoCache> = {};
      for (const repo of repoNames) {
        const c = await store.get(repo);
        // 前の版のアプリが保存した、今と形の違うキャッシュは表示に使わない（下で取り込み直す）。
        if (isCurrentCache(c)) loaded[repo] = c;
      }
      if (cancelled) return;
      cachesRef.current = loaded;
      setCaches(loaded);
      setReady(true);
      for (const repo of repoNames) {
        const c = loaded[repo];
        if (!c || Date.now() - Date.parse(c.checkedAt) > AUTO_CHECK_AFTER_MS) void syncRepo(repo);
      }
    })();
    return () => {
      cancelled = true;
    };
    // 起動時に一度だけ実行する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addRepo = useCallback<ProblemSourcesValue["addRepo"]>(
    (input) => {
      const repo = parseRepoName(input);
      if (!repo) return { ok: false, error: "owner/repo の形で入力してください" };
      if (repoNames.some((r) => r.toLowerCase() === repo.toLowerCase())) {
        return { ok: false, error: "登録済みです" };
      }
      const next = [...repoNames, repo];
      setRepoNames(next);
      writeLocal(REPOS_KEY, next);
      void syncRepo(repo);
      return { ok: true, repo };
    },
    [repoNames, syncRepo],
  );

  const removeRepo = useCallback(
    (repo: RepoName) => {
      const next = repoNames.filter((r) => r !== repo);
      setRepoNames(next);
      writeLocal(REPOS_KEY, next);
      void storeRef.current?.delete(repo);
      setCaches(({ [repo]: _, ...rest }) => rest);
      setErrors(({ [repo]: _, ...rest }) => rest);
    },
    [repoNames],
  );

  const syncAll = useCallback(async () => {
    await Promise.all(repoNames.map((r) => syncRepo(r)));
  }, [repoNames, syncRepo]);

  const value = useMemo<ProblemSourcesValue>(
    () => ({
      ready,
      persistent,
      repos: repoNames.map((repo) => ({ repo, cache: caches[repo], syncing: !!syncing[repo], error: errors[repo] })),
      addRepo,
      removeRepo,
      syncRepo,
      syncAll,
    }),
    [ready, persistent, repoNames, caches, syncing, errors, addRepo, removeRepo, syncRepo, syncAll],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProblemSources(): ProblemSourcesValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("ProblemSourcesProvider is missing");
  return v;
}

function describeError(err: unknown): { message: string; details: string[] } {
  if (err instanceof SyncError) return { message: err.message, details: err.details };
  if (err instanceof GitHubError) {
    if (err.kind === "rate-limited" && err.resetAt) {
      return { message: `${err.message}。${err.resetAt.toLocaleTimeString()} 以降に再試行してください。`, details: [] };
    }
    return { message: err.message, details: [] };
  }
  return { message: `予期しないエラー: ${(err as Error).message}`, details: [] };
}
