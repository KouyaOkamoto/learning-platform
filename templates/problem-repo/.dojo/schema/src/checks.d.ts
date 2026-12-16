// checks.js の型定義（TypeScript から使うため）。
export type Kind = "problem" | "manifest" | "progress" | "review";
export declare const KINDS: Kind[];
export declare const SIZE_LIMITS: Record<Kind, number>;
export interface AjvErrorLike {
  instancePath: string;
  message?: string;
  keyword: string;
  params: Record<string, any>;
}
export declare function formatAjvErrors(errors: AjvErrorLike[] | null | undefined): string[];
export declare function semanticCheck(kind: Kind, data: unknown, path?: string): string[];
export declare function checkRepoConsistency(
  manifest: { problems: Array<{ id: string; language: string; path: string; title: string; difficulty: number; tags: string[] }> },
  problemsByPath: Map<string, unknown>,
  allPaths?: Set<string>,
): string[];
export declare function isoWeekMonday(week: string): string | null;
export declare function normalizeOutput(s: string): string;
