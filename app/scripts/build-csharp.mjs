#!/usr/bin/env node
// C# の実行環境（app/runtimes/csharp/）を .NET SDK でビルドし、出力の _framework/ を public/runtime/csharp/ に置く。
//   npm run build:csharp -w app
// .NET SDK 10 が要る。置いたファイルはリポジトリに入れない（.gitignore）。GitHub Pages へは pages のワークフローがビルドして載せる。
// WebAssembly（.wasm）は gzip にした .gz だけを置き、Worker（public/runtime/csharp/worker.js）が読んで展開する
// （GitHub Pages は .wasm を圧縮して送らないことがあるため）。JavaScript はそのまま置く。.br は置かない。
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const project = join(appDir, "runtimes", "csharp", "DojoCSharp.csproj");
const dest = join(appDir, "public", "runtime", "csharp", "_framework");
const out = mkdtempSync(join(tmpdir(), "dojo-csharp-"));

const r = spawnSync("dotnet", ["publish", project, "-c", "Release", "-o", out, "--nologo"], { stdio: "inherit" });
if (r.error || r.status !== 0) {
  console.error(r.error ? `dotnet を実行できません: ${r.error.message}` : "C# の実行環境のビルドに失敗しました");
  process.exit(1);
}
const framework = join(out, "wwwroot", "_framework");
if (!existsSync(framework)) {
  console.error(`ビルドの出力に ${framework} がありません`);
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
cpSync(framework, dest, {
  recursive: true,
  filter: (src) => !src.endsWith(".br") && !src.endsWith(".wasm") && !(src.endsWith(".gz") && !src.endsWith(".wasm.gz")),
});
rmSync(out, { recursive: true, force: true });
console.log(`C# の実行環境を ${dest} に置きました（${readdirSync(dest).length} ファイル）`);
