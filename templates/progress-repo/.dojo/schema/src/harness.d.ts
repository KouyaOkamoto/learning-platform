// harness.js の型定義（TypeScript から使うため）。
export declare const RESULT_MARK: string;
export declare function sameResult(actual: string, expected: string): boolean;
export declare function parseHarnessOutput(stdout: string): Map<number, string>;
export declare function buildFunctionHarness(
  language: string,
  files: { name: string; code: string }[],
  testCases: { call: string }[],
): { files: { name: string; code: string }[]; entry: string };
