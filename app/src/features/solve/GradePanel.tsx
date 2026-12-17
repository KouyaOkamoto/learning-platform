// 自動採点の欄。言語の実行環境でテストケースを実行し、結果を出す。
import { useEffect, useState, useSyncExternalStore } from "react";
import type { CompileDiagnostic, Runtime, RuntimeStatus } from "../../languages";
import { buildRequest, grade, type AutoProblem, type GradeResult, type TestOutcome } from "./grading";
import type { FileMap } from "./workspace";

const IDLE: RuntimeStatus = { state: "idle", message: "" };

export function useRuntimeStatus(runtime: Runtime | null): RuntimeStatus {
  return useSyncExternalStore(
    (fn) => runtime?.subscribe(fn) ?? (() => {}),
    () => runtime?.status() ?? IDLE,
  );
}

const REASON_LABEL: Record<TestOutcome["reason"], string> = {
  "": "",
  wrong: "結果が違います",
  timeout: "時間切れ",
  exception: "例外",
  error: "実行できません",
  "no-result": "実行されませんでした",
};

export function GradePanel({
  problem,
  files,
  runtime,
  unavailable,
  onGraded,
}: {
  problem: AutoProblem;
  files: FileMap;
  runtime: Runtime | null;
  /** 実行できない理由（デモ用ビルドなど）。あれば採点ボタンを出さない */
  unavailable?: string;
  onGraded: (result: GradeResult) => void;
}) {
  const status = useRuntimeStatus(runtime);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // 問題を開いたら読み込みを始めておく（初回は時間がかかるため）
  useEffect(() => {
    if (!unavailable) runtime?.start();
  }, [runtime, unavailable]);

  async function run() {
    if (!runtime || running) return;
    setRunning(true);
    setFailure(null);
    try {
      const r = grade(problem, files, await runtime.execute(buildRequest(problem, files)));
      setResult(r);
      onGraded(r);
    } catch (err) {
      setFailure((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (unavailable || !runtime) {
    return (
      <section className="grade-panel" aria-label="採点">
        <p className="small muted">{unavailable ?? "この言語のブラウザでの実行はまだ準備中です。"}</p>
      </section>
    );
  }

  return (
    <section className="grade-panel" aria-label="採点">
      <div className="row spread wrap">
        <span className="small muted" aria-live="polite">
          {running ? "採点中…（実行中は画面が止まることがあります）" : runtimeLabel(status)}
        </span>
        <button type="button" onClick={run} disabled={running || status.state === "error"} aria-keyshortcuts="Control+Enter">
          {running ? "採点中…" : "採点する"}
        </button>
      </div>
      {status.state === "error" && (
        <p className="notice error small">
          Java の実行環境を読み込めませんでした: {status.message}。ページを読み込み直してください。
        </p>
      )}
      {failure && <p className="notice error small">採点できませんでした: {failure}</p>}
      {result && !running && <GradeResultView result={result} />}
    </section>
  );
}

function runtimeLabel(s: RuntimeStatus): string {
  if (s.state === "ready") return `実行環境: ${s.message}`;
  if (s.state === "loading") return s.message;
  return "";
}

function GradeResultView({ result }: { result: GradeResult }) {
  if (result.kind === "internal") {
    return <pre className="notice error small grade-pre">{`実行環境の内部エラー:\n${result.error}`}</pre>;
  }
  if (result.kind === "compile-error") {
    return (
      <div className="grade-result">
        <p className="grade-summary fail">コンパイルエラー</p>
        <Diagnostics items={result.diagnostics.filter((d) => d.kind === "ERROR")} />
        {result.error && <pre className="grade-pre small">{result.error}</pre>}
      </div>
    );
  }
  const brokenRules = result.rules.filter((r) => !r.ok);
  return (
    <div className="grade-result">
      <p className={`grade-summary ${result.cleared ? "ok" : "fail"}`}>
        {result.cleared ? "クリア！ " : ""}
        テスト {result.passed} / {result.total} 通過
        {result.rules.length > 0 && ` · 書き方の決まり ${result.rules.length - brokenRules.length} / ${result.rules.length}`}
      </p>
      {result.cleared && <p className="small">模範解答と比べられるようになりました。「記録する」で今回の挑戦を記録しましょう。</p>}
      {result.warnings.map((w, i) => (
        <p key={i} className="notice small">
          {w}
        </p>
      ))}
      <ol className="test-list">
        {result.tests.map((t) => (
          <TestRow key={t.index} t={t} />
        ))}
      </ol>
      {result.rules.length > 0 && (
        <ul className="rule-list small">
          {result.rules.map((r, i) => (
            <li key={i} className={r.ok ? "ok" : "fail"}>
              <span aria-hidden="true">{r.ok ? "✓" : "✗"}</span> {r.message}
              <span className="muted">（今のコードでは {r.count} 回）</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TestRow({ t }: { t: TestOutcome }) {
  const detail = !t.pass && (t.input || t.expected || t.actual || t.error);
  return (
    <li className={`test-row ${t.pass ? "ok" : "fail"}`}>
      <div className="row wrap small">
        <span aria-hidden="true">{t.pass ? "✓" : "✗"}</span>
        <span>{t.name}</span>
        {t.hidden && <span className="muted">（非公開のテスト）</span>}
        {!t.pass && <span className="test-reason">{REASON_LABEL[t.reason]}</span>}
        {t.ms !== null && <span className="muted">{t.ms} ms</span>}
        <span className="visually-hidden">{t.pass ? "通過" : "不合格"}</span>
      </div>
      {detail && (
        <div className="test-detail small">
          {t.input && (
            <>
              <div className="muted">入力</div>
              <pre className="grade-pre">{t.input}</pre>
            </>
          )}
          {t.expected && (
            <>
              <div className="muted">期待する結果</div>
              <pre className="grade-pre">{t.expected}</pre>
            </>
          )}
          {!t.hidden && t.reason === "wrong" && (
            <>
              <div className="muted">あなたの結果</div>
              <pre className="grade-pre">{t.actual === "" ? "（出力なし）" : t.actual}</pre>
            </>
          )}
          {t.error && <pre className="grade-pre error-text">{t.error}</pre>}
        </div>
      )}
    </li>
  );
}

function Diagnostics({ items }: { items: CompileDiagnostic[] }) {
  return (
    <ul className="diagnostics small">
      {items.map((d, i) => (
        <li key={i}>
          <span className="mono">
            {d.file}:{d.line}:{d.col}
          </span>{" "}
          {d.message}
        </li>
      ))}
    </ul>
  );
}
