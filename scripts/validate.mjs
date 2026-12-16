#!/usr/bin/env node
// 使い方:
//   node scripts/validate.mjs <kind> <file>...         種類を指定して検証する
//   node scripts/validate.mjs --repo <dir>              問題リポジトリ／進捗管理リポジトリを丸ごと検証する
// kind: problem | manifest | progress | review
import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { KINDS, createValidator } from "./lib/validator.mjs";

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
  const { readFileSync } = await import("node:fs");
  const manifestPath = join(args[1], "dojo-manifest.json");
  if (existsSync(manifestPath)) {
    try {
      const mf = JSON.parse(readFileSync(manifestPath, "utf8"));
      const listed = new Set((mf.problems ?? []).map((p) => p.path));
      const onDisk = new Set(targets.filter(([k]) => k === "problem").map(([, , rel]) => rel.replace(/\\/g, "/")));
      for (const p of listed) {
        if (!onDisk.has(p)) {
          failed++;
          console.log(`FAIL  manifest lists missing file: ${p}`);
        }
      }
      for (const p of onDisk) {
        if (!listed.has(p)) {
          failed++;
          console.log(`FAIL  problem file not listed in manifest: ${p}`);
        }
      }
      // manifest に写したタイトル等が問題ファイルと一致しているか。
      for (const entry of mf.problems ?? []) {
        if (!onDisk.has(entry.path)) continue;
        let p;
        try {
          p = JSON.parse(readFileSync(join(args[1], entry.path), "utf8"));
        } catch {
          continue; // 構文エラーは個別の検証で報告済み
        }
        for (const key of ["title", "difficulty", "language", "id"]) {
          if (p[key] !== entry[key]) {
            failed++;
            console.log(`FAIL  manifest ${key} of ${entry.path} differs from the problem file`);
          }
        }
        if (JSON.stringify(p.tags) !== JSON.stringify(entry.tags)) {
          failed++;
          console.log(`FAIL  manifest tags of ${entry.path} differ from the problem file`);
        }
      }
    } catch {
      // 構文エラーは個別の検証で報告済み
    }
  }
}

if (failed > 0) {
  console.log(`\n${failed} problem(s) found`);
  process.exit(1);
}
