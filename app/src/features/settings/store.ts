import { useSyncExternalStore } from "react";
import { DEMO_PROGRESS_REPO, IS_DEMO } from "../../shared/github";
import { readLocal, writeLocal } from "../../shared/storage";

export interface Settings {
  /** GitHub の Fine-grained Personal Access Token。JSON エクスポートには含めない。 */
  token: string | null;
  /** 進捗管理リポジトリ（owner/repo）。未登録なら null。 */
  progressRepo: string | null;
  /** 1日の目標問数 */
  dailyGoal: number;
  /** 日付の区切りに使うタイムゾーン（IANA 名）。null ならブラウザのもの。 */
  timezone: string | null;
}

const KEY = "settings";
// デモ用ビルドでは、メモリだけに書き込む進捗管理リポジトリを最初から登録しておく。
const DEFAULTS: Settings = { token: null, progressRepo: IS_DEMO ? DEMO_PROGRESS_REPO : null, dailyGoal: 3, timezone: null };

/** 使うタイムゾーン（設定がなければブラウザのもの）。 */
export function effectiveTimezone(s: Settings): string {
  return s.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
}

let current: Settings = { ...DEFAULTS, ...readLocal<Partial<Settings>>(KEY, {}) };
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  writeLocal(KEY, current);
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, getSettings);
}
