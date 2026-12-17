// 進捗管理リポジトリの読み込み。progress/ と reviews/ のファイルを一覧し、前回から中身が変わったもの
// （blob SHA が違うもの）だけを取り直して検証する。
import { GitHubError, type GitHubClient, type RepoName, type TreeEntry } from "../../shared/github";
import { parseAndValidate, SCHEMA_FINGERPRINT, SIZE_LIMITS, type DailyProgress, type Kind, type ParseResult, type WeeklyReview } from "../../shared/validation";

const PROGRESS_PATH = /^progress\/(\d{4}-\d{2}-\d{2})\.json$/;
const REVIEW_PATH = /^reviews\/(\d{4}-W\d{2})\.json$/;
const CONCURRENCY = 6;

export interface InvalidFile {
  path: string;
  errors: string[];
}

export interface HistoryData {
  /** 日付 → 進捗ファイル */
  days: Record<string, DailyProgress>;
  /** ISO 週 → 週次総評 */
  reviews: Record<string, WeeklyReview>;
}

export interface HistoryCache extends HistoryData {
  repo: RepoName;
  /** 読み込んだときの検証の規則の指紋。今の規則と違えば使わない。 */
  schema: string;
  /** 読み込んだコミット。空のリポジトリなら null。 */
  commit: string | null;
  syncedAt: string;
  /** パス → blob SHA（検証を通らなかったファイルも含む） */
  shas: Record<string, string>;
  invalid: InvalidFile[];
  /** ファイルが多すぎて GitHub が一覧を打ち切った */
  truncated: boolean;
}

export function isCurrentHistory(cache: HistoryCache | undefined | null, repo: RepoName): cache is HistoryCache {
  return !!cache && cache.schema === SCHEMA_FINGERPRINT && cache.repo === repo;
}

export async function syncHistory(
  client: GitHubClient,
  repo: RepoName,
  previousCache: HistoryCache | undefined,
  now: () => Date = () => new Date(),
): Promise<{ cache: HistoryCache; fetched: number }> {
  const previous = isCurrentHistory(previousCache, repo) ? previousCache : undefined;
  const syncedAt = now().toISOString();
  let commit: string;
  try {
    commit = await client.getHeadCommit(repo);
  } catch (err) {
    // コミットが1つもないリポジトリは 409 を返す。
    if (err instanceof GitHubError && err.kind === "conflict") {
      return { cache: emptyCache(repo, syncedAt), fetched: 0 };
    }
    throw err;
  }
  if (previous && previous.commit === commit) return { cache: { ...previous, syncedAt }, fetched: 0 };

  const tree = await client.listTree(repo, commit);
  type Target = TreeEntry & { kind: "progress" | "review"; key: string };
  const targets: Target[] = tree.entries.flatMap((e): Target[] => {
    const day = e.path.match(PROGRESS_PATH)?.[1];
    if (day) return [{ ...e, kind: "progress", key: day }];
    const week = e.path.match(REVIEW_PATH)?.[1];
    if (week) return [{ ...e, kind: "review", key: week }];
    return [];
  });

  // 前回と blob SHA が同じファイルは、前回の結果をそのまま使う。
  const reuse = (t: Target): unknown => {
    if (!previous || previous.shas[t.path] !== t.sha) return undefined;
    return t.kind === "progress" ? previous.days[t.key] : previous.reviews[t.key];
  };
  const reusedInvalid = new Map((previous?.invalid ?? []).map((i) => [i.path, i]));

  const toFetch = targets.filter((t) => reuse(t) === undefined && !(previous?.shas[t.path] === t.sha && reusedInvalid.has(t.path)));
  type Parsed = ParseResult<DailyProgress | WeeklyReview>;
  const results = await mapLimit(toFetch, CONCURRENCY, async (t): Promise<[string, Parsed]> => {
    const limit = SIZE_LIMITS[t.kind as Kind];
    if (t.size > limit) return [t.path, { ok: false, errors: [`file too large: ${t.size} bytes (limit ${limit})`] }];
    try {
      const text = await client.getBlobText(repo, t.sha, limit);
      return [t.path, parseAndValidate<DailyProgress | WeeklyReview>(t.kind, text, t.path)];
    } catch (err) {
      if (err instanceof GitHubError && (err.kind === "rate-limited" || err.kind === "unauthorized" || err.kind === "network")) throw err;
      return [t.path, { ok: false, errors: [(err as Error).message] }];
    }
  });
  const fetched = new Map(results);

  const cache = emptyCache(repo, syncedAt);
  cache.commit = commit;
  cache.truncated = tree.truncated;
  for (const t of targets) {
    cache.shas[t.path] = t.sha;
    const reused = reuse(t);
    const result: Parsed | undefined = reused !== undefined ? { ok: true, data: reused as DailyProgress | WeeklyReview } : fetched.get(t.path);
    if (!result) {
      const old = reusedInvalid.get(t.path);
      if (old) cache.invalid.push(old);
      continue;
    }
    if (!result.ok) {
      cache.invalid.push({ path: t.path, errors: result.errors });
    } else if (t.kind === "progress") {
      cache.days[t.key] = result.data as DailyProgress;
    } else {
      cache.reviews[t.key] = result.data as WeeklyReview;
    }
  }
  return { cache, fetched: toFetch.length };
}

function emptyCache(repo: RepoName, syncedAt: string): HistoryCache {
  return { repo, schema: SCHEMA_FINGERPRINT, commit: null, syncedAt, days: {}, reviews: {}, shas: {}, invalid: [], truncated: false };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
