// rules.js の型定義（TypeScript から使うため）。
export interface CodeRule {
  pattern: string;
  min?: number;
  max?: number;
  message: string;
}
export interface RuleResult {
  message: string;
  count: number;
  min?: number;
  max?: number;
  ok: boolean;
}
export declare const RULE_PATTERN_MAX: number;
export declare const RULE_CODE_MAX: number;
export declare function stripCommentsAndStrings(language: string, code: string): string;
export declare function compileRule(rule: CodeRule): RegExp | null;
export declare function checkRules(language: string, files: { name: string; code: string }[], rules: CodeRule[]): RuleResult[];
