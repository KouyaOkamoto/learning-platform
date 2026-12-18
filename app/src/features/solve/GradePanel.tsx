// 自動採点の欄。言語の実行環境でテストケースを実行し、結果を出す。
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getLanguage, type CompileDiagnostic, type Runtime, type RuntimeStatus } from "../../languages";
import {
  buildCustomRequest,
  buildRequest,
  customInputExample,
  customRunResult,
  grade,
  type AutoProblem,
  type CustomRunResult,
  type GradeResult,
  type TestOutcome,
} from "./grading";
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

/** 採点と「自分の入力で試す」の状態。通常の画面と全画面のエディタで同じものを使う。 */
export interface Grader {
  problem: AutoProblem;
  runtime: Runtime | null;
  /** 実行できない理由（デモ用ビルドなど）。あれば実行のボタンを出さない */
  unavailable?: string;
  status: RuntimeStatus;
  running: "grade" | "custom" | null;
  result: GradeResult | null;
  custom: CustomRunResult | null;
  customInput: string;
  setCustomInput: (value: string) => void;
  resetCustomInput: () => void;
  failure: string | null;
  isIo: boolean;
  /** 実行できる状態か（実行環境があり、読み込みに失敗していない） */
  canRun: boolean;
  run: () => Promise<void>;
  runCustom: () => Promise<void>;
}

/**
 * 採点の状態を持つ。problem が null（自動採点でない問題）のときは何もしない。
 * resetKey が変わると（再挑戦など）結果と自分の入力を初期状態に戻す。
 */
export function useGrader({
  problem,
  files,
  runtime,
  unavailable,
  onGraded,
  resetKey,
}: {
  problem: AutoProblem | null;
  files: FileMap;
  runtime: Runtime | null;
  unavailable?: string;
  onGraded: (result: GradeResult) => void;
  resetKey: unknown;
}): Grader | null {
  const status = useRuntimeStatus(runtime);
  // 採点と「自分の入力で試す」は同じ実行環境を使うので、同時には1つだけ動かす
  const [running, setRunning] = useState<"grade" | "custom" | null>(null);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [custom, setCustom] = useState<CustomRunResult | null>(null);
  const [customInput, setCustomInput] = useState(() => (problem ? customInputExample(problem) : ""));
  const [failure, setFailure] = useState<string | null>(null);
  const isIo = problem?.grading.type === "io";

  // 問題を開いたら読み込みを始めておく（初回は時間がかかるため）
  useEffect(() => {
    if (problem && !unavailable) runtime?.start();
  }, [problem, runtime, unavailable]);

  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    setResult(null);
    setCustom(null);
    setFailure(null);
    if (problem) setCustomInput(customInputExample(problem));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  if (!problem) return null;
  const p = problem;

  async function run() {
    if (!runtime || running) return;
    setRunning("grade");
    setFailure(null);
    try {
      const r = grade(p, files, await runtime.execute(buildRequest(p, files)));
      setResult(r);
      setCustom(null);
      onGraded(r);
    } catch (err) {
      setFailure(`採点できませんでした: ${(err as Error).message}`);
    } finally {
      setRunning(null);
    }
  }

  async function runCustom() {
    if (!runtime || running) return;
    if (!isIo && !customInput.trim()) {
      setFailure("呼び出しの式を入力してください");
      return;
    }
    setRunning("custom");
    setFailure(null);
    try {
      setCustom(customRunResult(p, await runtime.execute(buildCustomRequest(p, files, customInput))));
      setResult(null);
    } catch (err) {
      setFailure(`実行できませんでした: ${(err as Error).message}`);
    } finally {
      setRunning(null);
    }
  }

  return {
    problem: p,
    runtime,
    unavailable,
    status,
    running,
    result,
    custom,
    customInput,
    setCustomInput,
    resetCustomInput: () => setCustomInput(customInputExample(p)),
    failure,
    isIo,
    canRun: !unavailable && !!runtime && status.state !== "error",
    run,
    runCustom,
  };
}

/** 実行環境の状態、または実行中であることを1行で表す。 */
export function graderStatusText(g: Grader): string {
  return g.running ? `${g.running === "grade" ? "採点" : "実行"}中…（実行中は画面が止まることがあります）` : runtimeLabel(g.status);
}

/** 自分の入力の欄の説明。 */
export function customInputLabel(g: Grader): string {
  return g.isIo ? "標準入力（ここに書いた内容を main に渡します）" : "呼び出しの式（戻り値を表示します。採点のテストと同じ形で書きます）";
}

/** 実行環境の読み込みの失敗と、採点・実行の失敗の知らせ。 */
export function GraderNotices({ g }: { g: Grader }) {
  return (
    <>
      {g.status.state === "error" && (
        <p className="notice error small">
          {getLanguage(g.problem.language)?.name ?? g.problem.language} の実行環境を読み込めませんでした: {g.status.message}。ページを読み込み直してください。
        </p>
      )}
      {g.failure && <p className="notice error small">{g.failure}</p>}
    </>
  );
}

/** 採点の結果、または自分の入力での実行結果。実行中は出さない。 */
export function GraderOutput({ g }: { g: Grader }) {
  if (g.running) return null;
  return (
    <>
      {g.result && <GradeResultView result={g.result} language={g.problem.language} />}
      {g.custom && <CustomRunView result={g.custom} isIo={g.isIo} language={g.problem.language} />}
    </>
  );
}

export function GradePanel({ g }: { g: Grader }) {
  if (g.unavailable || !g.runtime) {
    return (
      <section className="grade-panel" aria-label="採点">
        <p className="small muted">{g.unavailable ?? "この言語のブラウザでの実行はまだ準備中です。"}</p>
      </section>
    );
  }

  return (
    <section className="grade-panel" aria-label="採点">
      <div className="row spread wrap">
        <span className="small muted" aria-live="polite">
          {graderStatusText(g)}
        </span>
        <button type="button" onClick={g.run} disabled={!!g.running || !g.canRun}>
          {g.running === "grade" ? "採点中…" : "採点する"}
        </button>
      </div>
      <details className="custom-run">
        <summary className="small">自分の入力で試す</summary>
        <div className="custom-run-body">
          <label className="stack-tight small">
            <span className="muted">{customInputLabel(g)}</span>
            <textarea
              className="mono"
              value={g.customInput}
              onChange={(e) => g.setCustomInput(e.target.value)}
              rows={g.isIo ? 4 : 2}
              spellCheck={false}
              maxLength={100000}
            />
          </label>
          <div className="row row-end">
            <button type="button" className="secondary small" onClick={g.resetCustomInput} disabled={!!g.running}>
              例に戻す
            </button>
            <button type="button" className="secondary small" onClick={g.runCustom} disabled={!!g.running || !g.canRun}>
              {g.running === "custom" ? "実行中…" : "実行"}
            </button>
          </div>
        </div>
      </details>
      <GraderNotices g={g} />
      <GraderOutput g={g} />
    </section>
  );
}

function runtimeLabel(s: RuntimeStatus): string {
  if (s.state === "ready") return `実行環境: ${s.message}`;
  if (s.state === "loading") return s.message;
  return "";
}

/** 実行前の検査で見つかった誤りの呼び名。コンパイルしない言語では構文エラー */
function errorLabel(language: string): string {
  return language === "python" || language === "javascript" ? "構文エラー" : "コンパイルエラー";
}

function GradeResultView({ result, language }: { result: GradeResult; language: string }) {
  if (result.kind === "internal") {
    return <pre className="notice error small grade-pre">{`実行環境の内部エラー:\n${result.error}`}</pre>;
  }
  if (result.kind === "compile-error") {
    return (
      <div className="grade-result">
        <p className="grade-summary fail">{errorLabel(language)}</p>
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

const STATUS_LABEL: Record<"timeout" | "exception" | "error", string> = { timeout: "時間切れ", exception: "例外", error: "実行できません" };

function CustomRunView({ result, isIo, language }: { result: CustomRunResult; isIo: boolean; language: string }) {
  if (result.kind === "internal") {
    return <pre className="notice error small grade-pre">{`実行環境の内部エラー:\n${result.error}`}</pre>;
  }
  if (result.kind === "compile-error") {
    return (
      <div className="grade-result">
        <p className="grade-summary fail">{errorLabel(language)}</p>
        <Diagnostics items={result.diagnostics.filter((d) => d.kind === "ERROR")} />
        {result.error && <pre className="grade-pre small">{result.error}</pre>}
      </div>
    );
  }
  const ok = result.status === "ok";
  return (
    <div className="grade-result small">
      <p className="row wrap">
        <strong>自分の入力での実行結果</strong>
        {!ok && <span className="test-reason">{STATUS_LABEL[result.status as keyof typeof STATUS_LABEL]}</span>}
        {result.ms !== null && <span className="muted">{result.ms} ms</span>}
        <span className="muted">（採点ではありません）</span>
      </p>
      {!isIo && result.value !== null && (
        <>
          <div className="muted">戻り値</div>
          <pre className="grade-pre">{result.value}</pre>
        </>
      )}
      {(isIo || result.stdout.trim() !== "") && (
        <>
          <div className="muted">標準出力</div>
          <pre className="grade-pre">{result.stdout === "" ? "（出力なし）" : result.stdout}</pre>
        </>
      )}
      {result.truncated && <p className="notice small">出力が多すぎるため、途中で切り捨てました</p>}
      {result.error && <pre className="grade-pre error-text">{result.error}</pre>}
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
          {d.file && (
            <>
              <span className="mono">
                {d.file}:{d.line}:{d.col}
              </span>{" "}
            </>
          )}
          {d.message}
        </li>
      ))}
    </ul>
  );
}
