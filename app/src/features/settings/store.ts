import { useSyncExternalStore } from "react";
import { readLocal, writeLocal } from "../../shared/storage";

export interface Settings {
  /** GitHub の Fine-grained Personal Access Token。JSON エクスポートには含めない。 */
  token: string | null;
}

const KEY = "settings";
const DEFAULTS: Settings = { token: null };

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
