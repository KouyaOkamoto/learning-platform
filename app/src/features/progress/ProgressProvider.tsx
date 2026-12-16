// 解答の記録と、進捗管理リポジトリへのプッシュを管理する。
// 記録はまずブラウザに保存し、すぐプッシュする。失敗したらブラウザに残し、次に開いたときか再送ボタンで送り直す。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient, GitHubError, IS_DEMO, parseRepoName } from "../../shared/github";
import { readLocal, writeLocal } from "../../shared/storage";
import type { ProgressEntry } from "../../shared/validation";
import { effectiveTimezone, getSettings, useSettings } from "../settings";
import { localDate, MergeError } from "./day";
import { addEntry, EMPTY, markPushed, pendingCount, pendingDates, prune, statusKey, type LocalProgress, type ProblemStatus } from "./local";
import { pushDay, PushError } from "./push";

const KEY = "progress";

export type PushState =
  | { kind: "idle" }
  | { kind: "pushing" }
  | { kind: "done"; at: string }
  | { kind: "not-configured"; message: string }
  | { kind: "error"; message: string; details: string[] };

interface ProgressValue {
  progress: LocalProgress;
  /** 今日（設定のタイムゾーンで見た日付） */
  today: string;
  pending: number;
  push: PushState;
  record(entry: ProgressEntry): void;
  pushNow(): Promise<void>;
  statusOf(repository: string, id: string): ProblemStatus | undefined;
}

const Ctx = createContext<ProgressValue | null>(null);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const timezone = effectiveTimezone(settings);
  const [progress, setProgress] = useState<LocalProgress>(() => prune(readLocal<LocalProgress>(KEY, EMPTY), localDate(new Date(), timezone)));
  const [push, setPush] = useState<PushState>({ kind: "idle" });
  const progressRef = useRef(progress);
  const running = useRef(false);
  const again = useRef(false);

  const save = useCallback((next: LocalProgress) => {
    progressRef.current = next;
    writeLocal(KEY, next);
    setProgress(next);
  }, []);

  const pushNow = useCallback(async () => {
    // 同時に走らせない。走っている間に頼まれたら、終わってからもう一度回す。
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        await pushPending();
      } while (again.current);
    } finally {
      running.current = false;
    }

    async function pushPending() {
      const dates = pendingDates(progressRef.current);
      if (dates.length === 0) return;
      const s = getSettings();
      const repo = s.progressRepo ? parseRepoName(s.progressRepo) : null;
      if (!repo) {
        setPush({ kind: "not-configured", message: "進捗管理リポジトリが未登録です。設定で登録すると、記録がプッシュされます。" });
        return;
      }
      if (!IS_DEMO && !s.token) {
        setPush({ kind: "not-configured", message: "プッシュにはアクセストークンが必要です。設定で登録してください。" });
        return;
      }
      setPush({ kind: "pushing" });
      const client = createClient({ token: s.token ?? undefined });
      try {
        for (const date of dates) {
          const day = progressRef.current.days[date]!;
          const { pushedKeys } = await pushDay(client, repo, date, day, s.dailyGoal);
          save(markPushed(progressRef.current, date, pushedKeys));
        }
        setPush({ kind: "done", at: new Date().toISOString() });
      } catch (err) {
        setPush({ kind: "error", ...describe(err) });
      }
    }
  }, [save]);

  const record = useCallback(
    (entry: ProgressEntry) => {
      const tz = effectiveTimezone(getSettings());
      const date = localDate(new Date(entry.finishedAt), tz);
      save(addEntry(progressRef.current, date, tz, entry));
      void pushNow();
    },
    [save, pushNow],
  );

  // 起動時と、進捗管理リポジトリやトークンを登録したときに、プッシュ待ちの記録を送る。
  useEffect(() => {
    if (pendingCount(progressRef.current) > 0) void pushNow();
  }, [settings.progressRepo, settings.token, pushNow]);

  const value = useMemo<ProgressValue>(
    () => ({
      progress,
      today: localDate(new Date(), timezone),
      pending: pendingCount(progress),
      push,
      record,
      pushNow,
      statusOf: (repository, id) => progress.status[statusKey(repository, id)],
    }),
    [progress, timezone, push, record, pushNow],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProgress(): ProgressValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("ProgressProvider is missing");
  return v;
}

function describe(err: unknown): { message: string; details: string[] } {
  if (err instanceof PushError) return { message: err.message, details: err.details };
  if (err instanceof MergeError) return { message: err.message, details: [] };
  if (err instanceof GitHubError) {
    if (err.kind === "conflict") return { message: "他の更新と重なり、書き込めませんでした。少し待って再送してください。", details: [] };
    if (err.kind === "not-found") return { message: "進捗管理リポジトリが見つかりません。名前と、アクセストークンの対象リポジトリを確かめてください。", details: [] };
    return { message: err.message, details: [] };
  }
  return { message: `予期しないエラー: ${(err as Error).message}`, details: [] };
}
