// 週次総評の採否（decision）を書き込む。ほかの項目は AI が書いたものなので一切変えない。
import { GitHubError, type GitHubClient, type RepoName } from "../../shared/github";
import { parseAndValidate, SIZE_LIMITS, validateData, type WeeklyReview } from "../../shared/validation";

export type Decision = WeeklyReview["decision"];

export class DecisionError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "DecisionError";
  }
}

const MAX_TRIES = 3;

export function reviewPath(week: string): string {
  return `reviews/${week}.json`;
}

/** 採否を作る。pending に戻すときは decidedAt を null にする（スキーマの決まり）。 */
export function makeDecision(status: Decision["status"], note: string, now: Date): Decision {
  const trimmed = note.trim();
  if (status === "pending") return { status, decidedAt: null, ...(trimmed ? { note: trimmed } : {}) };
  return { status, decidedAt: now.toISOString(), ...(trimmed ? { note: trimmed } : {}) };
}

/** リモートの総評を読み直し、decision だけを差し替えて書き込む。返り値は書き込んだ総評。 */
export async function writeDecision(client: GitHubClient, repo: RepoName, week: string, decision: Decision): Promise<WeeklyReview> {
  const path = reviewPath(week);
  for (let attempt = 1; ; attempt++) {
    const remote = await client.getLatestFile(repo, path, SIZE_LIMITS.review);
    if (!remote) throw new DecisionError(`${path} が進捗管理リポジトリにありません`);
    const parsed = parseAndValidate<WeeklyReview>("review", remote.text, path);
    if (!parsed.ok) throw new DecisionError(`${path} が検証を通らないため、書き込みを止めました`, parsed.errors);
    const next: WeeklyReview = { ...parsed.data, decision };
    const errors = validateData("review", next, path);
    if (errors.length) throw new DecisionError("採否が検証を通りません", errors);
    const label = decision.status === "accepted" ? "accept" : decision.status === "customized" ? "customize" : "reset";
    try {
      await client.putFile(repo, path, JSON.stringify(next, null, 2) + "\n", `Review ${week}: ${label}`, remote.sha);
      return next;
    } catch (err) {
      if (err instanceof GitHubError && err.kind === "conflict" && attempt < MAX_TRIES) continue;
      throw err;
    }
  }
}
