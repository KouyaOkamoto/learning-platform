// Node 用の検証器。Ajv を実行時にコンパイルして使う（CLI・GitHub Actions・テスト向け）。
// ブラウザでは CSP のため実行時コンパイルを使わず、ビルド時に生成した検証関数を使う。
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { KINDS, SIZE_LIMITS, formatAjvErrors, semanticCheck } from "./checks.js";

export { KINDS, SIZE_LIMITS, checkRepoConsistency, isoWeekMonday, normalizeOutput, semanticCheck } from "./checks.js";

export const SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "schemas");

/** 4つのスキーマを読み込む。 */
export function loadSchemas(schemaDir = SCHEMA_DIR) {
  return Object.fromEntries(
    KINDS.map((kind) => [kind, JSON.parse(readFileSync(join(schemaDir, `${kind}.schema.json`), "utf8"))]),
  );
}

export function createValidator(schemaDir = SCHEMA_DIR) {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const schemas = loadSchemas(schemaDir);
  const compiled = Object.fromEntries(KINDS.map((kind) => [kind, ajv.compile(schemas[kind])]));

  /**
   * データを検証する。
   * @param {string} kind problem | manifest | progress | review
   * @param {unknown} data パース済みのJSON
   * @param {{ path?: string }} [opts] path はリポジトリ内の相対パス
   * @returns {string[]} エラーメッセージ。空なら合格。
   */
  function validate(kind, data, opts = {}) {
    const fn = compiled[kind];
    if (!fn) throw new Error(`unknown kind: ${kind}`);
    if (!fn(data)) return formatAjvErrors(fn.errors);
    return semanticCheck(kind, data, opts.path ?? "");
  }

  /** ファイルを読み、サイズ・JSON構文・スキーマ・整合性をまとめて検証する。 */
  function validateFile(kind, filePath, opts = {}) {
    const size = statSync(filePath).size;
    if (size > SIZE_LIMITS[kind]) return [`file too large: ${size} bytes (limit ${SIZE_LIMITS[kind]})`];
    let data;
    try {
      data = JSON.parse(readFileSync(filePath, "utf8"));
    } catch (err) {
      return [`invalid JSON: ${err.message}`];
    }
    return validate(kind, data, { path: opts.path ?? filePath });
  }

  return { validate, validateFile };
}
