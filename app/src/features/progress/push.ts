// 1日分の記録を進捗管理リポジトリの progress/YYYY-MM-DD.json にプッシュする。
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import { parseAndValidate, SIZE_LIMITS, validateData, type DailyProgress } from "../../shared/validation";
import { entryKey, mergeDay, progressPath, serializeDay } from "./day";
import type { LocalDay } from "./local";

export class PushError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "PushError";
  }
}

/** その間に他で書き換えられていたら、読み直してやり直す回数。 */
const MAX_TRIES = 3;

/**
 * リモートのファイルを読み、ブラウザの記録を足して書き込む。返り値はリポジトリに入ったと確かめた記録のキー。
 * リモートのファイルが検証を通らないときは上書きせずに止める（AI や人が書いたものを壊さないため）。
 */
export async function pushDay(
  client: GitHubClient,
  repo: RepoName,
  date: string,
  day: LocalDay,
  dailyGoal: number,
  now: () => Date = () => new Date(),
): Promise<{ pushedKeys: string[]; added: number }> {
  const path = progressPath(date);
  for (let attempt = 1; ; attempt++) {
    const remoteFile = await client.getLatestFile(repo, path, SIZE_LIMITS.progress);
    let remote: DailyProgress | null = null;
    if (remoteFile) {
      const parsed = parseAndValidate<DailyProgress>("progress", remoteFile.text, path);
      if (!parsed.ok) throw new PushError(`進捗管理リポジトリの ${path} が検証を通らないため、書き込みを止めました`, parsed.errors);
      remote = parsed.data;
    }
    const { file, added } = mergeDay(remote, day.entries, { date, timezone: day.timezone, dailyGoal, now: now() });
    const keys = day.entries.map(entryKey);
    if (added === 0 && remote) return { pushedKeys: keys, added }; // すでに全部入っている

    const errors = validateData("progress", file, path);
    if (errors.length) throw new PushError("記録が検証を通りません", errors);
    const text = serializeDay(file);
    if (new TextEncoder().encode(text).length > SIZE_LIMITS.progress) {
      throw new PushError(`${path} が上限（${SIZE_LIMITS.progress} バイト）を超えます。提出コードが大きすぎる記録がないか確かめてください`);
    }
    try {
      await client.putFile(repo, path, text, `Record progress ${date} (+${added})`, remoteFile?.sha ?? null);
      return { pushedKeys: keys, added };
    } catch (err) {
      if (err instanceof GitHubError && err.kind === "conflict" && attempt < MAX_TRIES) continue;
      throw err;
    }
  }
}
