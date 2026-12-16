#!/usr/bin/env node
// packages/schema のスキーマから、ブラウザ用の検証関数と TypeScript の型を生成する。
// ブラウザでは CSP（unsafe-eval 禁止）のため Ajv を実行時にコンパイルできないので、ビルド時に生成しておく。
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import standaloneCode from "ajv/dist/standalone/index.js";
import { compile } from "json-schema-to-typescript";
import { KINDS, loadSchemas } from "@learning-platform/schema/node";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "shared", "validation", "generated");
mkdirSync(outDir, { recursive: true });

const schemas = loadSchemas();

/** 検証に使わない説明文を除く（生成コードに埋め込まれてサイズが増えるため）。値が文字列のものだけ消すので、
 *  properties の下の "title" などの項目定義（値はオブジェクト）は残る。 */
function stripDocs(node) {
  if (Array.isArray(node)) return node.map(stripDocs);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k, v]) => !((k === "description" || k === "title" || k === "$comment") && typeof v === "string"))
        .map(([k, v]) => [k, stripDocs(v)]),
    );
  }
  return node;
}
const runtimeSchemas = Object.fromEntries(Object.entries(schemas).map(([k, v]) => [k, stripDocs(v)]));

const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  inlineRefs: false, // $ref を参照ごとに展開しない（生成コードが数倍に膨らむため）
  schemas: Object.values(runtimeSchemas),
  code: { source: true, esm: true },
});
addFormats(ajv);

const exportsMap = Object.fromEntries(KINDS.map((k) => [k, schemas[k].$id]));
const header = "// このファイルは scripts/gen-validation.mjs が生成する。編集しないこと。\n";
// Ajv の ESM 出力には実行時ヘルパーの require() が残るので、import に書き換える。
const modules = [];
const body = standaloneCode(ajv, exportsMap).replace(/require\("([^"]+)"\)/g, (_, mod) => {
  if (!modules.includes(mod)) modules.push(mod);
  return `__req${modules.indexOf(mod)}`;
});
if (/\brequire\(/.test(body)) throw new Error("unexpected require() left in generated validators");
// CJS モジュールの import は、環境によって default が module.exports になったり exports.default になったりする。
// どちらでも module.exports 相当を取り出せるようにする。
const imports =
  modules.map((mod, i) => `import * as __ns${i} from "${mod}";\n`).join("") +
  "const __cjs = (ns) => (ns.default && typeof ns.default === \"object\" ? ns.default : ns);\n" +
  modules.map((_, i) => `const __req${i} = __cjs(__ns${i});\n`).join("");
writeFileSync(join(outDir, "validators.js"), header + imports + body.replace(/^"use strict";/, ""));
writeFileSync(
  join(outDir, "validators.d.ts"),
  header +
    "import type { ValidateFunction } from \"ajv\";\n" +
    KINDS.map((k) => `export declare const ${k}: ValidateFunction;\n`).join(""),
);

const TYPE_NAMES = { problem: "Problem", manifest: "Manifest", progress: "Progress", review: "Review" };
// スキーマごとに別ファイルにする（Language などの名前が重なるため）。
mkdirSync(join(outDir, "types"), { recursive: true });
for (const kind of KINDS) {
  const ts = await compile(schemas[kind], TYPE_NAMES[kind], {
    bannerComment: "",
    additionalProperties: false,
    declareExternallyReferenced: true,
    maxItems: -1, // 配列の件数制限をタプル型に展開しない
    style: { semi: true },
  });
  writeFileSync(join(outDir, "types", `${kind}.ts`), header + ts);
}
// 検証の規則（スキーマと整合性チェック）の指紋。ブラウザに保存した問題のキャッシュに記録し、
// 規則が変わったら古いキャッシュを使わずに取り込み直す（古い形のデータで画面が壊れないように）。
const checksSource = readFileSync(createRequire(import.meta.url).resolve("@learning-platform/schema"), "utf8");
const fingerprint = createHash("sha256")
  .update(JSON.stringify(KINDS.map((k) => schemas[k])))
  .update(checksSource)
  .digest("hex")
  .slice(0, 16);
writeFileSync(join(outDir, "fingerprint.ts"), header + `export const SCHEMA_FINGERPRINT = "${fingerprint}";\n`);

console.log(`generated validators and types for ${KINDS.join(", ")} (fingerprint ${fingerprint})`);
