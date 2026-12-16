import { useState } from "react";

// 取り消せない操作のボタン。押すと確認の文言とボタンに切り替わる（confirm() は埋め込み先で使えないことがあるため）。
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  onConfirm,
  className = "danger",
}: {
  label: string;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={className} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="row confirm" role="group" aria-label={question}>
      <span className="small">{question}</span>
      <button
        type="button"
        className="danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className="secondary" onClick={() => setAsking(false)} autoFocus>
        やめる
      </button>
    </span>
  );
}
