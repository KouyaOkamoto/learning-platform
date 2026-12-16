#!/usr/bin/env node
// 使い方:
//   node scripts/validate.mjs <kind> <file>...         種類を指定して検証する
//   node scripts/validate.mjs --repo <dir>              問題リポジトリ／進捗管理リポジトリを丸ごと検証する
// kind: problem | manifest | progress | review
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { KINDS, checkRepoConsistency, createValidator } from "../src/node.js";

const { validateFile } = createValidator();
const args = process.argv.slice(2);

function usage() {
  console.error("usage: validate.mjs <kind> <file>... | validate.mjs --repo <dir>");
  console.error(`kind: ${KINDS.join(" | ")}`);
  process.exit(2);
}

/** リポジトリ内の検証対象を [kind, path] の一覧で返す。 */
function collectRepo(dir) {
  const targets = [];
  const add = (kind, rel) => targets.push([kind, join(dir, rel), rel]);
  if (existsSync(join(dir, "dojo-manifest.json"))) add("manifest", "dojo-manifest.json");
  const listJson = (sub) =>
    existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).filter((f) => f.endsWith(".json")) : [];
  if (existsSync(join(dir, "problems"))) {
    for (const lang of readdirSync(join(dir, "problems"))) {
      for (const f of listJson(join("problems", lang))) add("problem", join("problems", lang, f));
    }
  }
  for (const f of listJson("progress")) add("progress", join("progress", f));
  for (const f of listJson("reviews")) add("review", join("reviews", f));
  return targets;
}

let targets;
if (args[0] === "--repo") {
  if (!args[1]) usage();
  targets = collectRepo(args[1]);
  if (targets.length === 0) console.warn(`no data files found under ${args[1]}`);
} else {
  const [kind, ...files] = args;
  if (!KINDS.includes(kind) || files.length === 0) usage();
  targets = files.map((f) => [kind, f, f]);
}

let failed = 0;
for (const [kind, file, rel] of targets) {
  const errors = validateFile(kind, file, { path: rel });
  if (errors.length === 0) {
    console.log(`ok    ${kind.padEnd(8)} ${relative(process.cwd(), file)}`);
  } else {
    failed++;
    console.log(`FAIL  ${kind.padEnd(8)} ${relative(process.cwd(), file)}`);
    for (const e of errors) console.log(`        ${e}`);
  }
}

// manifest と problems/ の対応も確認する（--repo のときだけ）。
if (args[0] === "--repo") {
  const readJson = (p) => {
    try {
      return JSON.parse(readFileSync(p, "utf8"));
    } catch {
      return null; // 構文エラーは個別の検証で報告済み
    }
  };
  const manifest = existsSync(join(args[1], "dojo-manifest.json")) ? readJson(join(args[1], "dojo-manifest.json")) : null;
  if (manifest && Array.isArray(manifest.problems)) {
    const problemFiles = targets.filter(([k]) => k === "problem");
    const allPaths = new Set(problemFiles.map(([, , rel]) => rel.replace(/\\/g, "/")));
    const byPath = new Map();
    for (const [, file, rel] of problemFiles) {
      const data = readJson(file);
      if (data) byPath.set(rel.replace(/\\/g, "/"), data);
    }
    for (const e of checkRepoConsistency(manifest, byPath, allPaths)) {
      failed++;
      console.log(`FAIL  ${e}`);
    }
  }
}

if (failed > 0) {
  console.log(`\n${failed} problem(s) found`);
  process.exit(1);
}
