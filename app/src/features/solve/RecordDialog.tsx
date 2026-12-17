// 解答を記録するダイアログ。結果・理解度・メモはユーザが入れ、時間・ヒント数・コードなどは自動で入れる。
import { useEffect, useState } from "react";
import { Modal } from "../../shared/ui";
import type { ProgressEntry } from "../../shared/validation";
import { formatDuration } from "./useActiveTime";

export type RecordInput = Pick<ProgressEntry, "result" | "understanding" | "memo">;

const RESULTS: { value: ProgressEntry["result"]; label: string; hint: string }[] = [
  { value: "solved", label: "解けた", hint: "自分の力で最後まで書けた" },
  { value: "partial", label: "一部できた", hint: "ヒントや模範解答を見て仕上げた、一部だけ書けた" },
  { value: "unsolved", label: "解けなかった", hint: "手が止まった、方針が立たなかった" },
];
const UNDERSTANDING = ["", "わからない", "あやふや", "なんとなく", "説明できる", "人に教えられる"];

export function RecordDialog({
  open,
  onClose,
  onSubmit,
  seconds,
  hintsUsed,
  attempt,
  review,
  error,
  solvedBlocked,
  initialResult,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: RecordInput) => void;
  seconds: number;
  hintsUsed: number;
  attempt: number;
  /** 解き直し（2回目以降の挑戦）。復習として記録し、今日の目標には数えない */
  review?: boolean;
  /** 記録できなかったときの理由（検証エラーなど） */
  error?: string | null;
  /** 「解けた」を選べない理由（あきらめた、テストに通っていない）。null なら選べる */
  solvedBlocked?: string | null;
  /** 開いたときに選んでおく結果 */
  initialResult?: ProgressEntry["result"] | null;
}) {
  const [result, setResult] = useState<ProgressEntry["result"] | null>(null);
  const [understanding, setUnderstanding] = useState<number | null>(null);
  const [memo, setMemo] = useState("");
  useEffect(() => {
    if (open) {
      setResult(initialResult ?? null);
      setUnderstanding(null);
      setMemo("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ready = result !== null && understanding !== null;

  return (
    <Modal open={open} onClose={onClose} title="解答を記録" className="record-modal" closeButton={false}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSubmit({ result, understanding, memo: memo.trim() });
        }}
      >
        <fieldset className="choice-group">
          <legend>結果</legend>
          {RESULTS.map((r) => {
            const blocked = r.value === "solved" && !!solvedBlocked;
            return (
              <label key={r.value} className={`choice${blocked ? " disabled" : ""}`}>
                <input
                  type="radio"
                  name="result"
                  value={r.value}
                  checked={result === r.value}
                  disabled={blocked}
                  onChange={() => setResult(r.value)}
                />
                <span>
                  <strong>{r.label}</strong>
                  <span className="small muted"> {blocked ? solvedBlocked : r.hint}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <fieldset className="choice-group">
          <legend>理解度</legend>
          <div className="row wrap">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="choice choice-inline">
                <input type="radio" name="understanding" value={n} checked={understanding === n} onChange={() => setUnderstanding(n)} />
                <span>
                  {n} <span className="small muted">{UNDERSTANDING[n]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="stack-tight">
          <span>メモ（任意）</span>
          <textarea
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            maxLength={5000}
            rows={4}
            placeholder="つまずいたところ、わかったこと、次に試したいこと。週次の総評で AI が読みます"
          />
        </label>
        <p className="small muted">
          自動で記録: 所要時間 {formatDuration(seconds)}・ヒント {hintsUsed} 個・{attempt} 回目の挑戦・今のコード
        </p>
        {review && <p className="small muted">同じ問題の解き直しなので、復習として記録します。週ごとの集計や累計には数えますが、今日の目標の問題数には数えません。</p>}
        <p className="small muted">記録すると解答は凍結します。解き直すときは「再挑戦」から初期状態で始めます。</p>
        {error && <p className="error small">{error}</p>}
        <div className="row row-end">
          <button type="button" className="secondary" onClick={onClose}>
            やめる
          </button>
          <button type="submit" disabled={!ready}>
            記録する
          </button>
        </div>
      </form>
    </Modal>
  );
}
