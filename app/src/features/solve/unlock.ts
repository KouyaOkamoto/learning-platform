import { readLocal, writeLocal } from "../../shared/storage";

// 問題ごとの「クリアしたか」「あきらめて模範解答を見たか」。模範解答はどちらかになるまで見せない。
// 挑戦の回数（attempt）も残し、その挑戦の中でクリアした・あきらめたかを記録のダイアログで使う。
export interface UnlockState {
  /** 初めてクリアした日時（自動採点に通った、または自己判定の問題を「解けた」で記録した） */
  clearedAt?: string;
  /** クリアした挑戦の回数（最後のもの） */
  clearedAttempt?: number;
  /** 初めてあきらめて模範解答を見た日時 */
  gaveUpAt?: string;
  /** あきらめた挑戦の回数（最後のもの） */
  gaveUpAttempt?: number;
  /** 「再挑戦」で始めた挑戦の回数。記録した後の解答は凍結し、再挑戦で次の挑戦を始める */
  retryAttempt?: number;
}

const key = (repo: string, id: string) => `unlock:${repo}:${id}`;

export function loadUnlock(repo: string, id: string): UnlockState {
  const v = readLocal<unknown>(key(repo, id), null);
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const out: UnlockState = {};
  if (typeof o.clearedAt === "string") out.clearedAt = o.clearedAt;
  if (typeof o.clearedAttempt === "number") out.clearedAttempt = o.clearedAttempt;
  if (typeof o.gaveUpAt === "string") out.gaveUpAt = o.gaveUpAt;
  if (typeof o.gaveUpAttempt === "number") out.gaveUpAttempt = o.gaveUpAttempt;
  if (typeof o.retryAttempt === "number") out.retryAttempt = o.retryAttempt;
  return out;
}

export function saveUnlock(repo: string, id: string, state: UnlockState): void {
  writeLocal(key(repo, id), state);
}

export function markCleared(state: UnlockState, attempt: number, now: Date): UnlockState {
  return { ...state, clearedAt: state.clearedAt ?? now.toISOString(), clearedAttempt: attempt };
}

export function markGaveUp(state: UnlockState, attempt: number, now: Date): UnlockState {
  return { ...state, gaveUpAt: state.gaveUpAt ?? now.toISOString(), gaveUpAttempt: attempt };
}

/**
 * 記録した後の解答は凍結する（読むだけ）。「再挑戦」で次の挑戦（recorded + 1 回目）を始めると解ける。
 * recorded はこれまでに記録した回数。
 */
export function isFrozen(state: UnlockState, recorded: number): boolean {
  return recorded > 0 && state.retryAttempt !== recorded + 1;
}

export function startRetry(state: UnlockState, recorded: number): UnlockState {
  return { ...state, retryAttempt: recorded + 1 };
}

/** 模範解答を見てよいか。以前に「解けた」で記録した問題も、クリアしたものとみなす。 */
export function isUnlocked(state: UnlockState, solvedBefore: boolean): boolean {
  return !!state.clearedAt || !!state.gaveUpAt || solvedBefore;
}
