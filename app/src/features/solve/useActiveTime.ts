// 問題に取り組んだ時間。タブが見えている間だけ数える（席を外してタブを閉じた時間などを入れないため）。
// initial を渡すと、その時間から数え始める（ページを離れて戻ったとき、前の続きから数えるため）。
import { useCallback, useEffect, useRef, useState } from "react";

export function useActiveTime(initial?: { startedAt: Date; elapsedMs: number }) {
  const [startedAt, setStartedAt] = useState(() => initial?.startedAt ?? new Date());
  const acc = useRef(initial?.elapsedMs ?? 0); // これまでに数えた時間（ミリ秒）
  const since = useRef<number | null>(document.visibilityState === "visible" ? Date.now() : null);

  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === "visible") {
        since.current ??= Date.now();
      } else if (since.current !== null) {
        acc.current += Date.now() - since.current;
        since.current = null;
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  /** 今までの時間（ミリ秒） */
  const elapsedMs = useCallback(() => acc.current + (since.current !== null ? Date.now() - since.current : 0), []);

  /** 今までの時間（秒） */
  const seconds = useCallback(() => Math.round(elapsedMs() / 1000), [elapsedMs]);

  /** 記録したあと、次の挑戦のために数え直す */
  const reset = useCallback(() => {
    acc.current = 0;
    since.current = document.visibilityState === "visible" ? Date.now() : null;
    setStartedAt(new Date());
  }, []);

  return { startedAt, seconds, elapsedMs, reset };
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}時間${m}分` : m > 0 ? `${m}分${s}秒` : `${s}秒`;
}
