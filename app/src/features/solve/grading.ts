// 自動採点（io / function）。言語の実行環境でテストケースを実行し、期待値と比べる。
// 比べ方は問題リポジトリの検証（.dojo/tools/check-solutions.mjs）と同じ規則（packages/schema）を使う。
import { IO_ENTRY_FILES, normalizeOutput } from "@learning-platform/schema";
import { buildFunctionHarness, parseHarnessOutput, RESULT_MARK, sameResult } from "@learning-platform/schema/harness";
import { checkRules, type RuleResult } from "@learning-platform/schema/rules";
import type { CompileDiagnostic, ExecutionRequest, ExecutionResult, ProgramRun } from "../../languages";
import type { Problem } from "../../shared/validation";
import type { FileMap } from "./workspace";

/** timeLimitMs を省略した問題の制限時間（テスト1件あたり） */
export const DEFAULT_TIME_LIMIT_MS = 2000;
/** function の採点はまとめて1回実行するので、全体の制限はこの値で頭打ちにする */
const FUNCTION_TOTAL_LIMIT_MS = 30000;

export type AutoProblem = Problem & { grading: { type: "io" | "function" } };

export function isAutoGraded(p: Problem): p is AutoProblem {
  return p.grading.type === "io" || p.grading.type === "function";
}

export interface TestOutcome {
  index: number;
  name: string;
  hidden: boolean;
  pass: boolean;
  /** 不合格の理由の短い説明 */
  reason: "" | "wrong" | "timeout" | "exception" | "error" | "no-result";
  /** 画面に出す入力（io は標準入力、function は呼び出しの式）。hidden なら空 */
  input: string;
  expected: string;
  actual: string;
  /** 例外・時間切れなどの説明 */
  error: string;
  ms: number | null;
}

export type GradeResult =
  | { kind: "compile-error"; diagnostics: CompileDiagnostic[]; error: string }
  | { kind: "internal"; error: string }
  | {
      kind: "graded";
      tests: TestOutcome[];
      passed: number;
      total: number;
      rules: RuleResult[];
      /** テストにすべて通り、決まりもすべて守った */
      cleared: boolean;
      warnings: string[];
      diagnostics: CompileDiagnostic[];
    };

/** 採点に使うファイル（読み取り専用のファイルは問題のまま、書き換えるファイルは今のコード）。 */
export function gradingFiles(p: Problem, files: FileMap): Array<{ name: string; code: string }> {
  return p.files.map((f) => ({ name: f.name, code: f.readOnly ? f.code : (files[f.name] ?? "") }));
}

/** 実行の入口の名前（拡張子なし）。null（すべてのファイルをまとめてビルドする言語）なら空。 */
function entryName(fileName: string | null): string {
  return fileName === null ? "" : fileName.replace(/\.[^.]+$/, "");
}

/** 実行の依頼を作る。 */
export function buildRequest(p: AutoProblem, files: FileMap): ExecutionRequest {
  const all = gradingFiles(p, files);
  const limit = p.grading.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  if (p.grading.type === "io") {
    const entry = IO_ENTRY_FILES[p.language];
    if (entry === undefined) throw new Error(`${p.language} の入出力の採点にはまだ対応していません`);
    return { files: all, entry: entryName(entry), inputs: p.grading.testCases.map((t) => t.input), limitMs: limit };
  }
  const harness = buildFunctionHarness(p.language, all, p.grading.testCases);
  return {
    files: [...all, ...harness.files],
    entry: entryName(harness.entry),
    inputs: [""],
    limitMs: Math.min(limit * p.grading.testCases.length, FUNCTION_TOTAL_LIMIT_MS),
  };
}

/** 実行結果を採点する。 */
export function grade(p: AutoProblem, files: FileMap, result: ExecutionResult): GradeResult {
  if (result.phase === "internal") return { kind: "internal", error: result.error };
  if (result.phase === "compile") return { kind: "compile-error", diagnostics: result.diagnostics, error: result.error ?? "" };

  const tests: TestOutcome[] = [];
  const warnings = result.warning ? [result.warning] : [];
  if (p.grading.type === "io") {
    p.grading.testCases.forEach((t, i) => {
      const run = result.runs[i];
      const hidden = !!t.hidden;
      const base = { index: i, name: t.name ?? `テスト${i + 1}`, hidden, input: hidden ? "" : t.input, expected: hidden ? "" : t.expectedOutput };
      if (!run) {
        tests.push({ ...base, pass: false, reason: "no-result", actual: "", error: "結果がありません", ms: null });
        return;
      }
      if (run.truncated) warnings.push(`${base.name}: 出力が多すぎるため、途中で切り捨てました`);
      const actual = hidden ? "" : run.stdout;
      if (run.status !== "ok") {
        tests.push({ ...base, pass: false, reason: run.status, actual, error: run.error, ms: run.runMs });
        return;
      }
      const pass = normalizeOutput(run.stdout) === normalizeOutput(t.expectedOutput);
      tests.push({ ...base, pass, reason: pass ? "" : "wrong", actual, error: "", ms: run.runMs });
    });
  } else {
    const run = result.runs[0];
    const outputs = parseHarnessOutput(run?.stdout ?? "");
    // 実行が途中で止まったとき（時間切れ・例外）は、最初に結果のないテストにその理由を付ける
    let blamed = false;
    p.grading.testCases.forEach((t, i) => {
      const hidden = !!t.hidden;
      const base = { index: i, name: t.name ?? `テスト${i + 1}`, hidden, input: hidden ? "" : t.call, expected: hidden ? "" : t.expected };
      const actual = outputs.get(i);
      if (actual === undefined) {
        const reason = run && run.status !== "ok" && !blamed ? run.status : "no-result";
        if (reason !== "no-result") blamed = true;
        const error = reason === "no-result" ? "前のテストで止まったため、実行されませんでした" : (run?.error ?? "");
        tests.push({ ...base, pass: false, reason, actual: "", error, ms: null });
        return;
      }
      if (actual.startsWith("!")) {
        tests.push({ ...base, pass: false, reason: "exception", actual: hidden ? "" : actual, error: `例外: ${actual.slice(1)}`, ms: null });
        return;
      }
      const pass = sameResult(actual, t.expected);
      tests.push({ ...base, pass, reason: pass ? "" : "wrong", actual: hidden ? "" : actual, error: "", ms: null });
    });
  }

  const editable = p.files.filter((f) => !f.readOnly).map((f) => ({ name: f.name, code: files[f.name] ?? "" }));
  const rules = checkRules(p.language, editable, p.grading.rules ?? []);
  const passed = tests.filter((t) => t.pass).length;
  return {
    kind: "graded",
    tests,
    passed,
    total: tests.length,
    rules,
    cleared: passed === tests.length && rules.every((r) => r.ok),
    warnings,
    diagnostics: result.diagnostics,
  };
}

// ---- 自分の入力で実行 -----------------------------------------------------------
// 採点とは別に、ユーザが書いた入力でコードを動かして結果を見る。io は標準入力、function は呼び出しの式。

/** 自分の入力で試すときの入力の初期値（最初の公開テストケース）。 */
export function customInputExample(p: AutoProblem): string {
  if (p.grading.type === "io") return p.grading.testCases.find((t) => !t.hidden)?.input ?? "";
  return p.grading.testCases.find((t) => !t.hidden)?.call ?? "";
}

export function buildCustomRequest(p: AutoProblem, files: FileMap, input: string): ExecutionRequest {
  const all = gradingFiles(p, files);
  const limitMs = p.grading.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  if (p.grading.type === "io") {
    const entry = IO_ENTRY_FILES[p.language];
    if (entry === undefined) throw new Error(`${p.language} の入出力の実行にはまだ対応していません`);
    return { files: all, entry: entryName(entry), inputs: [input], limitMs };
  }
  const harness = buildFunctionHarness(p.language, all, [{ call: input }]);
  return { files: [...all, ...harness.files], entry: entryName(harness.entry), inputs: [""], limitMs };
}

export type CustomRunResult =
  | { kind: "compile-error"; diagnostics: CompileDiagnostic[]; error: string }
  | { kind: "internal"; error: string }
  | {
      kind: "ran";
      status: ProgramRun["status"];
      /** 標準出力（function は結果の行を除いた、コードが出力したもの） */
      stdout: string;
      /** function の戻り値（表示用の文字列）。例外や時間切れで得られなければ null */
      value: string | null;
      /** 例外・時間切れなどの説明 */
      error: string;
      ms: number | null;
      truncated: boolean;
    };

export function customRunResult(p: AutoProblem, result: ExecutionResult): CustomRunResult {
  if (result.phase === "internal") return { kind: "internal", error: result.error };
  if (result.phase === "compile") return { kind: "compile-error", diagnostics: result.diagnostics, error: result.error ?? "" };
  const run = result.runs[0];
  if (!run) return { kind: "internal", error: "結果がありません" };
  if (p.grading.type === "io") {
    return { kind: "ran", status: run.status, stdout: run.stdout, value: null, error: run.error, ms: run.runMs, truncated: run.truncated };
  }
  const out = parseHarnessOutput(run.stdout).get(0);
  const stdout = run.stdout
    .split("\n")
    .filter((l) => !l.startsWith(RESULT_MARK))
    .join("\n");
  if (out !== undefined && out.startsWith("!")) {
    return { kind: "ran", status: "exception", stdout, value: null, error: `例外: ${out.slice(1)}`, ms: run.runMs, truncated: run.truncated };
  }
  return { kind: "ran", status: run.status, stdout, value: out ?? null, error: run.error, ms: run.runMs, truncated: run.truncated };
}
