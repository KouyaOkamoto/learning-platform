#!/usr/bin/env node
// 自動採点（io）の問題について、模範解答をテストケースで実行し、期待出力と一致するかを確かめる。
//   node .dojo/tools/check-solutions.mjs                 manifest にある io の問題をすべて確かめる
//   node .dojo/tools/check-solutions.mjs <problem.json>  指定した問題だけ確かめる
//   --strict  実行環境がなくて確かめられなかった問題があれば失敗にする
//
// 出力の比較は道場の採点と同じ規則（改行コード・行末の空白・末尾の空行を無視）で行う。
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeOutput } from "../schema/src/checks.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// 言語ごとのファイル名・ビルド・実行コマンド。
const LANGS = {
  java: { file: "Main.java", probe: ["javac", "-version"], build: [["javac", "Main.java"]], run: ["java", "-cp", ".", "Main"] },
  python: { file: "main.py", probe: ["python3", "--version"], build: [], run: ["python3", "main.py"] },
  javascript: { file: "main.js", probe: ["node", "--version"], build: [], run: ["node", "main.js"] },
  c: { file: "main.c", probe: ["gcc", "--version"], build: [["gcc", "-O2", "-std=c17", "-o", "main", "main.c", "-lm"]], run: ["./main"] },
  cpp: { file: "main.cpp", probe: ["g++", "--version"], build: [["g++", "-O2", "-std=c++17", "-o", "main", "main.cpp"]], run: ["./main"] },
  csharp: {
    file: "Program.cs",
    probe: ["dotnet", "--version"],
    extraFiles: {
      "solution.csproj":
        '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><Nullable>disable</Nullable><ImplicitUsings>enable</ImplicitUsings></PropertyGroup></Project>\n',
    },
    build: [["dotnet", "build", "-c", "Release", "-o", "out", "--nologo", "-v", "q"]],
    run: ["dotnet", "out/solution.dll"],
  },
};

const available = {};
function hasRuntime(lang) {
  if (!(lang in available)) {
    const [cmd, ...args] = LANGS[lang].probe;
    available[lang] = spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
  }
  return available[lang];
}

function targets() {
  const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (files.length) return files;
  const manifest = JSON.parse(readFileSync(join(repoRoot, "dojo-manifest.json"), "utf8"));
  return manifest.problems.map((p) => join(repoRoot, p.path));
}

function checkProblem(file) {
  const p = JSON.parse(readFileSync(file, "utf8"));
  if (p.grading?.type !== "io") return { status: "skip", detail: "self grading" };
  const lang = LANGS[p.language];
  if (!lang) return { status: "fail", detail: `unknown language ${p.language}` };
  if (!hasRuntime(p.language)) return { status: "unchecked", detail: `${lang.probe[0]} not found` };

  const dir = mkdtempSync(join(tmpdir(), "dojo-solution-"));
  try {
    writeFileSync(join(dir, lang.file), p.solution.code);
    for (const [name, content] of Object.entries(lang.extraFiles ?? {})) writeFileSync(join(dir, name), content);
    for (const [cmd, ...args] of lang.build) {
      const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: 120000 });
      if (r.status !== 0) return { status: "fail", detail: `build failed:\n${(r.stderr || r.stdout || "").trim()}` };
    }
    const limit = Math.max((p.grading.timeLimitMs ?? 2000) * 3, 10000); // ローカルでは起動時間を見込んで緩める
    const failures = [];
    p.grading.testCases.forEach((tc, i) => {
      const name = tc.name ?? `#${i + 1}`;
      const [cmd, ...args] = lang.run;
      const r = spawnSync(cmd, args, { cwd: dir, input: tc.input, encoding: "utf8", timeout: limit });
      if (r.error?.code === "ETIMEDOUT" || r.signal) {
        failures.push(`${name}: timed out (${limit} ms)`);
      } else if (r.status !== 0) {
        failures.push(`${name}: exit code ${r.status}\n${(r.stderr || "").trim()}`);
      } else if (normalizeOutput(r.stdout) !== normalizeOutput(tc.expectedOutput)) {
        failures.push(`${name}: output differs\n  expected: ${JSON.stringify(tc.expectedOutput)}\n  actual:   ${JSON.stringify(r.stdout)}`);
      }
    });
    if (failures.length) return { status: "fail", detail: failures.join("\n") };
    return { status: "ok", detail: `${p.grading.testCases.length} test case(s)` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const strict = process.argv.includes("--strict");
let failed = 0;
let unchecked = 0;
for (const file of targets()) {
  if (!existsSync(file)) {
    failed++;
    console.log(`FAIL       ${file}: not found`);
    continue;
  }
  const { status, detail } = checkProblem(file);
  if (status === "fail") failed++;
  if (status === "unchecked") unchecked++;
  const label = { ok: "ok", skip: "skip", unchecked: "UNCHECKED", fail: "FAIL" }[status];
  const rel = file.startsWith(repoRoot) ? file.slice(repoRoot.length + 1) : file;
  console.log(`${label.padEnd(10)} ${rel}  ${detail.split("\n")[0]}`);
  for (const line of detail.split("\n").slice(1)) console.log(`             ${line}`);
}

if (unchecked) console.log(`\n${unchecked} problem(s) not checked because the runtime is missing`);
if (failed || (strict && unchecked)) process.exit(1);
