// 道場で読み込むデータの検証。スキーマ検証はビルド時に生成した関数、整合性チェックは packages/schema の checks.js を使う。
import * as generated from "./generated/validators.js";
import { SIZE_LIMITS, formatAjvErrors, semanticCheck, type Kind } from "@learning-platform/schema";

export type { Problem, IoGrading, SelfGrading } from "./generated/types/problem";
export type { DojoManifest as Manifest, Entry as ManifestEntry } from "./generated/types/manifest";
export type { DailyProgress, Entry as ProgressEntry, ProblemRef } from "./generated/types/progress";
export type { WeeklyReview } from "./generated/types/review";
export type { Kind };
export { SIZE_LIMITS };
export { checkRepoConsistency, normalizeOutput } from "@learning-platform/schema";
export { SCHEMA_FINGERPRINT } from "./generated/fingerprint";

export type Language = "java" | "c" | "cpp" | "csharp" | "python" | "javascript";

/** パース済みのデータを検証する。返り値はエラーメッセージ（空なら合格）。 */
export function validateData(kind: Kind, data: unknown, path = ""): string[] {
  const fn = generated[kind];
  if (!fn(data)) return formatAjvErrors(fn.errors);
  return semanticCheck(kind, data, path);
}

export type ParseResult<T> = { ok: true; data: T } | { ok: false; errors: string[] };

/** JSON 文字列をサイズ上限・構文・スキーマ・整合性の順に検証する。 */
export function parseAndValidate<T>(kind: Kind, text: string, path = ""): ParseResult<T> {
  const size = new TextEncoder().encode(text).length;
  if (size > SIZE_LIMITS[kind]) return { ok: false, errors: [`file too large: ${size} bytes (limit ${SIZE_LIMITS[kind]})`] };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { ok: false, errors: [`invalid JSON: ${(err as Error).message}`] };
  }
  const errors = validateData(kind, data, path);
  return errors.length ? { ok: false, errors } : { ok: true, data: data as T };
}
