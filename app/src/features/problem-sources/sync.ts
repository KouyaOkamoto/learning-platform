// 問題リポジトリの同期。manifest を読み、問題を1問ずつ取得して検証する。
// 前回のキャッシュがあれば、コミット間で変わったファイルだけを取り直して API の利用回数を抑える。
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import {
  SCHEMA_FINGERPRINT,
  SIZE_LIMITS,
  checkRepoConsistency,
  parseAndValidate,
  type Manifest,
  type ParseResult,
  type ManifestEntry,
  type Problem,
} from "../../shared/validation";

export const MANIFEST_PATH = "dojo-manifest.json";

export interface InvalidProblem {
  path: string;
  id: string;
  errors: string[];
}

export interface RepoCache {
  repo: RepoName;
  /** 取り込んだときの検証の規則の指紋（SCHEMA_FINGERPRINT）。今の規則と違うキャッシュは使わない。 */
  schema: string;
  /** 取り込んだ時点のコミット SHA。進捗の記録に残す。 */
  commit: string;
  /** 問題を取り込んだ日時 */
  syncedAt: string;
  /** 更新の有無を最後に確かめた日時 */
  checkedAt: string;
  /** 検証を通った問題（manifest の順） */
  problems: Problem[];
  /** 検証を通らず除外した問題 */
  invalid: InvalidProblem[];
  warnings: string[];
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "SyncError";
  }
}

export interface SyncResult {
  cache: RepoCache;
  /** 実際に取得した問題ファイルの数（差分同期の確認用） */
  fetched: number;
}

const CONCURRENCY = 6;

/**
 * 今の検証の規則で取り込んだキャッシュか。アプリの更新でスキーマが変わると、
 * 古いキャッシュの問題は今の画面が期待する形と違うことがあるので、使わずに取り込み直す。
 */
export function isCurrentCache(cache: RepoCache | undefined | null): cache is RepoCache {
  return !!cache && cache.schema === SCHEMA_FINGERPRINT;
}

export async function syncRepository(
  client: GitHubClient,
  repo: RepoName,
  previousCache: RepoCache | undefined,
  now: () => Date = () => new Date(),
): Promise<SyncResult> {
  const previous = isCurrentCache(previousCache) ? previousCache : undefined;
  const commit = await client.getHeadCommit(repo);
  const timestamp = now().toISOString();
  if (previous && previous.commit === commit) {
    return { cache: { ...previous, checkedAt: timestamp }, fetched: 0 };
  }

  let manifestText: string;
  try {
    manifestText = await client.getFileText(repo, MANIFEST_PATH, commit, SIZE_LIMITS.manifest);
  } catch (err) {
    if (err instanceof GitHubError && err.kind === "not-found") {
      throw new SyncError(`${MANIFEST_PATH} がありません。問題リポジトリのテンプレートから作ったリポジトリか確かめてください。`);
    }
    throw err;
  }
  const parsed = parseAndValidate<Manifest>("manifest", manifestText, MANIFEST_PATH);
  if (!parsed.ok) throw new SyncError(`${MANIFEST_PATH} が検証を通りません`, parsed.errors);
  const manifest = parsed.data;

  const warnings: string[] = [];
  if (manifest.repository.toLowerCase() !== repo.toLowerCase()) {
    warnings.push(`${MANIFEST_PATH} の repository が "${manifest.repository}" になっています（このリポジトリは "${repo}"）`);
  }

  // 前回から変わっていない問題は取り直さない。
  const reusable = new Map<string, Problem>();
  if (previous) {
    let changed: Set<string> | null = null;
    try {
      const cmp = await client.compareCommits(repo, previous.commit, commit);
      if (cmp.changedPaths) changed = new Set(cmp.changedPaths);
    } catch (err) {
      if (isFatal(err)) throw err;
      // 履歴の書き換えなどで比較できなければ、すべて取り直す。
    }
    if (changed) {
      for (const p of previous.problems) {
        const path = `problems/${p.language}/${p.id}.json`;
        if (!changed.has(path)) reusable.set(path, p);
      }
    }
  }

  const toFetch = manifest.problems.filter((e) => !reusable.has(e.path));
  const fetchedResults = await mapLimit(toFetch, CONCURRENCY, async (entry): Promise<[string, ParseResult<Problem>]> => {
    try {
      const text = await client.getFileText(repo, entry.path, commit, SIZE_LIMITS.problem);
      return [entry.path, parseAndValidate<Problem>("problem", text, entry.path)];
    } catch (err) {
      if (isFatal(err)) throw err;
      const msg = err instanceof GitHubError && err.kind === "not-found" ? "manifest にあるファイルが見つかりません" : (err as Error).message;
      return [entry.path, { ok: false, errors: [msg] }];
    }
  });
  const fetched = new Map(fetchedResults);

  const problems: Problem[] = [];
  const invalid: InvalidProblem[] = [];
  for (const entry of manifest.problems) {
    const result: ParseResult<Problem> = reusable.has(entry.path)
      ? { ok: true, data: reusable.get(entry.path)! }
      : fetched.get(entry.path)!;
    if (!result.ok) {
      invalid.push({ path: entry.path, id: entry.id, errors: result.errors });
      continue;
    }
    const mismatch = checkEntry(entry, result.data);
    if (mismatch.length) {
      invalid.push({ path: entry.path, id: entry.id, errors: mismatch });
      continue;
    }
    problems.push(result.data);
  }

  return {
    cache: { repo, schema: SCHEMA_FINGERPRINT, commit, syncedAt: timestamp, checkedAt: timestamp, problems, invalid, warnings },
    fetched: toFetch.length,
  };
}

/** manifest のエントリと問題ファイルの中身が一致しているか。 */
function checkEntry(entry: ManifestEntry, problem: Problem): string[] {
  return checkRepoConsistency({ problems: [entry] }, new Map([[entry.path, problem]]));
}

/** 続けても意味がないエラー（認証・回数制限・通信断）。途中までのキャッシュを作らずに中断する。 */
function isFatal(err: unknown): boolean {
  return err instanceof GitHubError && (err.kind === "rate-limited" || err.kind === "unauthorized" || err.kind === "network");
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
