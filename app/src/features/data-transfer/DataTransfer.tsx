// JSON エクスポート／インポート。リポジトリなしでも、持ち出したデータを閲覧できるようにする。
import { useRef, useState } from "react";
import { useHistory } from "../history";
import { useProblemSources } from "../problem-sources";
import { useSettings } from "../settings";
import { buildExport, exportFileName, IMPORT_MAX_BYTES, parseImport } from "./transfer";

export function DataTransfer() {
  const history = useHistory();
  const settings = useSettings();
  const { repos } = useProblemSources();
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string; details?: string[] } | null>(null);

  function download() {
    const now = new Date();
    const file = buildExport(history.days, history.reviews, {
      progressRepo: settings.progressRepo,
      problemRepos: repos.map((r) => r.repo),
      dailyGoal: settings.dailyGoal,
      timezone: settings.timezone,
    }, now);
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(now);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage({ kind: "ok", text: `${file.progress.length} 日分の記録と ${file.reviews.length} 件の総評を書き出しました（アクセストークンは含みません）。` });
  }

  async function load(f: File) {
    if (f.size > IMPORT_MAX_BYTES) {
      setMessage({ kind: "error", text: "ファイルが大きすぎます" });
      return;
    }
    const result = parseImport(await f.text());
    if (!result.ok) {
      setMessage({ kind: "error", text: "読み込めませんでした", details: result.errors });
      return;
    }
    await history.setImported({ ...result.data, importedAt: new Date().toISOString() });
    setMessage({
      kind: "ok",
      text: `${result.days} 日分の記録と ${result.reviews} 件の総評を読み込みました。${history.source.kind === "repo" ? "進捗管理リポジトリを登録している間は、リポジトリの内容を表示します。登録を解除すると、読み込んだデータを表示します。" : ""}`,
      details: result.skipped.length ? [`検証を通らず除いたもの（${result.skipped.length} 件）:`, ...result.skipped.slice(0, 10)] : undefined,
    });
  }

  return (
    <section className="card stack" aria-labelledby="transfer-title">
      <h2 id="transfer-title">データの書き出しと読み込み</h2>
      <p className="small muted">
        全部の記録と週次総評を1つの JSON ファイルにします。アクセストークンは含めません。読み込んだデータは、進捗管理リポジトリを登録していないときに表示します（リポジトリには書き込みません）。
      </p>
      <div className="row wrap">
        <button type="button" onClick={download}>
          JSON を書き出す
        </button>
        <button type="button" className="secondary" onClick={() => input.current?.click()}>
          JSON を読み込む
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
        {history.imported && (
          <button type="button" className="secondary" onClick={() => void history.setImported(null).then(() => setMessage({ kind: "ok", text: "読み込んだデータを消しました" }))}>
            読み込んだデータを消す
          </button>
        )}
      </div>
      {history.imported && (
        <p className="small muted">
          読み込んだデータ: {Object.keys(history.imported.days).length} 日分・総評 {Object.keys(history.imported.reviews).length} 件（
          {new Date(history.imported.importedAt).toLocaleString("ja-JP")}）
        </p>
      )}
      {message && (
        <div className={`notice small${message.kind === "error" ? " error" : ""}`} role={message.kind === "error" ? "alert" : "status"}>
          <p>{message.text}</p>
          {message.details && (
            <ul>
              {message.details.map((d, i) => (
                <li key={i} className="mono">
                  {d}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
