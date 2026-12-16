#!/usr/bin/env node
// packages/schema の検証一式を各テンプレートの .dojo/schema/ にコピーする。
//   node tools/sync-templates.mjs           コピーする
//   node tools/sync-templates.mjs --check   ずれていれば失敗する（CI 用）
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = join(root, "packages", "schema");
const TEMPLATES = ["problem-repo"]; // progress-repo はステップ5で追加する
const COPIED = ["schemas", "src", "bin"];

/** テンプレートに置く package.json。依存はインストール済みの版に固定する。 */
function templatePackageJson() {
  const src = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const pinned = {};
  for (const dep of Object.keys(src.dependencies)) {
    pinned[dep] = JSON.parse(readFileSync(join(root, "node_modules", dep, "package.json"), "utf8")).version;
  }
  return (
    JSON.stringify(
      {
        name: "dojo-schema",
        private: true,
        type: "module",
        description: "learning-platform の packages/schema から自動でコピーしたもの。直接編集しないこと。",
        dependencies: pinned,
      },
      null,
      2,
    ) + "\n"
  );
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p) : [p];
  });
}

/** 期待する中身を { 相対パス: 内容 } で返す。 */
function expectedFiles() {
  const files = {};
  for (const sub of COPIED) {
    for (const f of listFiles(join(pkgDir, sub))) files[relative(pkgDir, f)] = readFileSync(f, "utf8");
  }
  files["package.json"] = templatePackageJson();
  return files;
}

const check = process.argv.includes("--check");
const expected = expectedFiles();
let drift = 0;

for (const t of TEMPLATES) {
  const dest = join(root, "templates", t, ".dojo", "schema");
  if (check) {
    const actual = Object.fromEntries(listFiles(dest).map((f) => [relative(dest, f), readFileSync(f, "utf8")]));
    for (const [rel, content] of Object.entries(expected)) {
      if (actual[rel] !== content) {
        drift++;
        console.log(`out of date: templates/${t}/.dojo/schema/${rel}`);
      }
    }
    for (const rel of Object.keys(actual)) {
      if (!(rel in expected)) {
        drift++;
        console.log(`unexpected: templates/${t}/.dojo/schema/${rel}`);
      }
    }
  } else {
    rmSync(dest, { recursive: true, force: true });
    for (const [rel, content] of Object.entries(expected)) {
      mkdirSync(dirname(join(dest, rel)), { recursive: true });
      writeFileSync(join(dest, rel), content);
    }
    console.log(`synced templates/${t}/.dojo/schema (${Object.keys(expected).length} files)`);
  }
}

if (check && drift) {
  console.log("\nrun `npm run sync-templates` to update the templates");
  process.exit(1);
}
if (check) console.log("templates are in sync with packages/schema");
