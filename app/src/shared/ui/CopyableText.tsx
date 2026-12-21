import { useState } from "react";

/** そのまま貼り付けて使う文章と、そのコピーボタン。 */
export function CopyableText({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="stack-tight">
      <pre className="code request-text">{text}</pre>
      <div className="row">
        <button type="button" className="secondary small" onClick={() => void copy()}>
          コピーする
        </button>
        {state === "copied" && <span className="small muted">コピーしました</span>}
        {state === "failed" && <span className="small error">コピーできませんでした。上の文章を選択してコピーしてください。</span>}
      </div>
    </div>
  );
}
