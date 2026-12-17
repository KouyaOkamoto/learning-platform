import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESULT_MARK } from "@learning-platform/schema/harness";
import type { ExecutionResult, ProgramRun } from "../../languages";
import type { Problem } from "../../shared/validation";
import { buildCustomRequest, buildRequest, customInputExample, customRunResult, DEFAULT_TIME_LIMIT_MS, grade, isAutoGraded, type AutoProblem } from "./grading";
import { isFrozen, isUnlocked, markCleared, markGaveUp, startRetry } from "./unlock";

const fixture = (id: string) =>
  JSON.parse(readFileSync(join(__dirname, `../../../../tools/fixtures/problem-repo/problems/java/${id}.json`), "utf8")) as Problem;
const ioProblem = fixture("java-stream-word-count") as AutoProblem;
const fnProblem = fixture("java-stream-refactor-loop") as AutoProblem;
const ok = (stdout: string, runMs = 5): ProgramRun => ({ status: "ok", error: "", stdout, truncated: false, runMs });
const ran = (runs: ProgramRun[]): ExecutionResult => ({ phase: "run", ok: true, diagnostics: [], runs });
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const harnessOut = (values: Record<number, string>) =>
  Object.entries(values)
    .map(([i, v]) => `${RESULT_MARK}${i}\t${b64(v)}`)
    .join("\n");
const starter = (p: Problem) => Object.fromEntries(p.files.map((f) => [f.name, f.code]));
const solved = (p: Problem) => Object.fromEntries(p.solution.files.map((f) => [f.name, f.code]));

describe("buildRequest", () => {
  it("io は入口のクラスを、テストケースの入力ごとに実行する", () => {
    if (ioProblem.grading.type !== "io") throw new Error("fixture");
    const req = buildRequest(ioProblem, starter(ioProblem));
    expect(req.entry).toBe("Main");
    expect(req.inputs).toEqual(ioProblem.grading.testCases.map((t) => t.input));
    expect(req.limitMs).toBe(ioProblem.grading.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS);
    expect(req.files.map((f) => f.name)).toEqual(ioProblem.files.map((f) => f.name));
  });

  it("function はハーネスを足して1回だけ実行する", () => {
    const req = buildRequest(fnProblem, starter(fnProblem));
    expect(req.entry).toBe("DojoHarness");
    expect(req.inputs).toEqual([""]);
    expect(req.files.map((f) => f.name)).toEqual(["Report.java", "DojoHarness.java"]);
    expect(req.limitMs).toBe(DEFAULT_TIME_LIMIT_MS * 4);
  });

  it("読み取り専用のファイルは問題のまま使う", () => {
    const p = { ...fnProblem, files: [...fnProblem.files, { name: "Lib.java", code: "class Lib {}", readOnly: true }] } as AutoProblem;
    const req = buildRequest(p, { ...starter(p), "Lib.java": "class Lib { hacked }" });
    expect(req.files.find((f) => f.name === "Lib.java")?.code).toBe("class Lib {}");
  });
});

describe("grade", () => {
  it("io: 出力の行末の空白と末尾の空行は無視し、非公開のテストは中身を出さない", () => {
    if (ioProblem.grading.type !== "io") throw new Error("fixture");
    const cases = ioProblem.grading.testCases;
    const runs = cases.map((t, i) => (i === 0 ? ok(t.expectedOutput.replace(/\n/g, "  \n") + "\n\n") : ok("wrong\n")));
    const r = grade(ioProblem, starter(ioProblem), ran(runs));
    if (r.kind !== "graded") throw new Error(r.kind);
    expect(r.tests[0]!.pass).toBe(true);
    expect(r.passed).toBe(1);
    expect(r.cleared).toBe(false);
    const hidden = r.tests.find((t) => t.hidden);
    expect(hidden).toMatchObject({ pass: false, reason: "wrong", input: "", expected: "", actual: "" });
  });

  it("io: 時間切れ・例外は理由を付ける", () => {
    if (ioProblem.grading.type !== "io") throw new Error("fixture");
    const runs: ProgramRun[] = ioProblem.grading.testCases.map(() => ({ status: "timeout", error: "2000ms 以内に終わりませんでした", stdout: "", truncated: false, runMs: 2000 }));
    const r = grade(ioProblem, starter(ioProblem), ran(runs));
    if (r.kind !== "graded") throw new Error(r.kind);
    expect(r.tests.every((t) => t.reason === "timeout" && t.error.includes("2000ms"))).toBe(true);
  });

  it("function: テストに通っても、書き方の決まりを破っていればクリアではない", () => {
    if (fnProblem.grading.type !== "function") throw new Error("fixture");
    const all = Object.fromEntries(fnProblem.grading.testCases.map((t, i) => [i, t.expected]));
    const result = ran([ok(harnessOut(all))]);
    const before = grade(fnProblem, starter(fnProblem), result);
    if (before.kind !== "graded") throw new Error(before.kind);
    expect(before.passed).toBe(before.total);
    expect(before.rules.filter((x) => !x.ok).map((x) => x.message)).toEqual(["for は使わない", "if は使わない", "stream() を使う"]);
    expect(before.cleared).toBe(false);

    const after = grade(fnProblem, solved(fnProblem), result);
    if (after.kind !== "graded") throw new Error(after.kind);
    expect(after.cleared).toBe(true);
  });

  it("function: 例外は「!」で始まる結果、途中で止まったら残りは実行されなかった扱い", () => {
    const run: ProgramRun = { status: "timeout", error: "時間切れ", stdout: harnessOut({ 0: "!java.lang.NullPointerException: x" }), truncated: false, runMs: 8000 };
    const r = grade(fnProblem, solved(fnProblem), ran([run]));
    if (r.kind !== "graded") throw new Error(r.kind);
    expect(r.tests.map((t) => t.reason)).toEqual(["exception", "timeout", "no-result", "no-result"]);
    expect(r.tests[0]!.error).toBe("例外: java.lang.NullPointerException: x");
  });

  it("コンパイルエラーと内部エラーはそのまま返す", () => {
    const diag = { kind: "ERROR" as const, file: "Report.java", line: 3, col: 5, message: "';' がありません" };
    expect(grade(fnProblem, {}, { phase: "compile", ok: false, diagnostics: [diag] })).toEqual({ kind: "compile-error", diagnostics: [diag], error: "" });
    expect(grade(fnProblem, {}, { phase: "internal", ok: false, error: "boom" })).toEqual({ kind: "internal", error: "boom" });
  });

  it("self の問題は自動採点ではない", () => {
    const self = { ...fnProblem, grading: { type: "self", reviewCriteria: ["x"] } } as Problem;
    expect(isAutoGraded(self)).toBe(false);
    expect(isAutoGraded(fnProblem)).toBe(true);
  });
});

describe("unlock", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  it("クリアするか、あきらめるか、以前に解けていれば模範解答を見られる", () => {
    expect(isUnlocked({}, false)).toBe(false);
    expect(isUnlocked({}, true)).toBe(true);
    expect(isUnlocked(markCleared({}, 1, now), false)).toBe(true);
    expect(isUnlocked(markGaveUp({}, 1, now), false)).toBe(true);
  });
  it("最初に達成した日時は残し、挑戦の回数は最新にする", () => {
    const later = new Date("2026-12-18T00:00:00Z");
    expect(markCleared(markCleared({}, 1, now), 3, later)).toEqual({ clearedAt: now.toISOString(), clearedAttempt: 3 });
  });
});

describe("記録した後の凍結", () => {
  it("記録が無ければ凍結しない", () => {
    expect(isFrozen({}, 0)).toBe(false);
  });
  it("記録すると凍結し、再挑戦で次の挑戦が始まる", () => {
    expect(isFrozen({}, 1)).toBe(true);
    const s = startRetry({}, 1);
    expect(s.retryAttempt).toBe(2);
    expect(isFrozen(s, 1)).toBe(false);
    // 再挑戦の挑戦を記録すると、また凍結する
    expect(isFrozen(s, 2)).toBe(true);
  });
  it("ほかの端末で記録が増えたら凍結する", () => {
    expect(isFrozen(startRetry({}, 1), 3)).toBe(true);
  });
});

describe("自分の入力で試す", () => {
  it("io: 書いた入力1つで main を実行する。初期値は最初の公開テストの入力", () => {
    if (ioProblem.grading.type !== "io") throw new Error("fixture");
    expect(customInputExample(ioProblem)).toBe(ioProblem.grading.testCases.find((t) => !t.hidden)!.input);
    const req = buildCustomRequest(ioProblem, starter(ioProblem), "a b a\n");
    expect(req).toMatchObject({ entry: "Main", inputs: ["a b a\n"], limitMs: ioProblem.grading.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS });
    const r = customRunResult(ioProblem, ran([ok("a 2\nb 1\n", 12)]));
    expect(r).toMatchObject({ kind: "ran", status: "ok", stdout: "a 2\nb 1\n", value: null, ms: 12 });
  });

  it("function: 書いた式だけをハーネスで呼び、戻り値とコードの出力を分ける", () => {
    const req = buildCustomRequest(fnProblem, starter(fnProblem), "Report.total(List.of())");
    expect(req.entry).toBe("DojoHarness");
    expect(req.files.find((f) => f.name === "DojoHarness.java")?.code).toContain("Report.total(List.of())");
    expect(req.limitMs).toBe(fnProblem.grading.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS);
    const r = customRunResult(fnProblem, ran([ok(`debug\n${harnessOut({ 0: "0" })}\n`)]));
    expect(r).toMatchObject({ kind: "ran", status: "ok", value: "0" });
    if (r.kind === "ran") expect(r.stdout.trim()).toBe("debug");
  });

  it("function: 例外は戻り値の代わりに説明を出す", () => {
    const r = customRunResult(fnProblem, ran([ok(harnessOut({ 0: "!java.lang.NullPointerException: x" }))]));
    expect(r).toMatchObject({ kind: "ran", status: "exception", value: null, error: "例外: java.lang.NullPointerException: x" });
  });

  it("コンパイルエラーはそのまま返す", () => {
    const r = customRunResult(fnProblem, { phase: "compile", ok: false, diagnostics: [], error: "boom" } as unknown as ExecutionResult);
    expect(r).toMatchObject({ kind: "compile-error", error: "boom" });
  });
});
