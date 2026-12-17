#!/usr/bin/env node
// 自動採点（io / function）の問題について、模範解答をテストケースで実行し、期待どおりかを確かめる。
//   node .dojo/tools/check-solutions.mjs                 manifest にある自動採点の問題をすべて確かめる
//   node .dojo/tools/check-solutions.mjs <problem.json>  指定した問題だけ確かめる
//   --strict  実行環境がなくて確かめられなかった問題があれば失敗にする
//
// 出力の比較は道場の採点と同じ規則で行う。io は改行コード・行末の空白・末尾の空行を無視し、
// function は戻り値を言語ごとの表示形式にした文字列を比べる（.dojo/schema/src/harness.js）。
// 書き方の決まり（grading.rules）があれば、模範解答が決まりを守っているかも確かめる（.dojo/schema/src/rules.js）。
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IO_ENTRY_FILES, normalizeOutput } from "../schema/src/checks.js";
import { buildFunctionHarness, parseHarnessOutput, sameResult } from "../schema/src/harness.js";
import { checkRules } from "../schema/src/rules.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// 言語ごとのビルド・実行コマンド。io は入口のファイル（IO_ENTRY_FILES）から、function はハーネスから実行する。
const LANGS = {
  java: {
    probe: ["javac", "-version"],
    build: (names) => [["javac", "-encoding", "UTF-8", ...names.filter((n) => n.endsWith(".java"))]],
    run: (entry) => ["java", "-cp", ".", entry.replace(/\.java$/, "")],
  },
  python: { probe: ["python3", "--version"], build: () => [], run: (entry) => ["python3", entry] },
  javascript: { probe: ["node", "--version"], build: () => [], run: (entry) => ["node", entry] },
  c: {
    probe: ["gcc", "--version"],
    build: (names) => [["gcc", "-O2", "-std=c17", "-o", "main", ...names.filter((n) => n.endsWith(".c")), "-lm"]],
    run: () => ["./main"],
  },
  cpp: {
    probe: ["g++", "--version"],
    build: (names) => [["g++", "-O2", "-std=c++17", "-o", "main", ...names.filter((n) => n.endsWith(".cpp"))]],
    run: () => ["./main"],
  },
  csharp: {
    probe: ["dotnet", "--version"],
    extraFiles: {
      "solution.csproj":
        '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><Nullable>disable</Nullable><ImplicitUsings>enable</ImplicitUsings></PropertyGroup></Project>\n',
    },
    build: () => [["dotnet", "build", "-c", "Release", "-o", "out", "--nologo", "-v", "q"]],
    run: () => ["dotnet", "out/solution.dll"],
  },
};

/** 模範解答のファイルの組: 読み取り専用のファイルはそのまま、書き換えるファイルは模範解答に置き換える。 */
function solutionFiles(p) {
  const solved = new Map(p.solution.files.map((f) => [f.name, f.code]));
  return p.files.map((f) => ({ name: f.name, code: f.readOnly ? f.code : (solved.get(f.name) ?? f.code) }));
}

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
  const type = p.grading?.type;
  if (type !== "io" && type !== "function") return { status: "skip", detail: "self grading" };
  const lang = LANGS[p.language];
  if (!lang) return { status: "fail", detail: `unknown language ${p.language}` };
  if (!hasRuntime(p.language)) return { status: "unchecked", detail: `${lang.probe[0]} not found` };

  const files = solutionFiles(p);
  const editable = new Set(p.files.filter((f) => !f.readOnly).map((f) => f.name));
  const broken = checkRules(p.language, files.filter((f) => editable.has(f.name)), p.grading.rules ?? []).filter((r) => !r.ok);
  if (broken.length) {
    return { status: "fail", detail: `solution breaks rules:\n${broken.map((r) => `${r.message} (found ${r.count})`).join("\n")}` };
  }
  let entry = IO_ENTRY_FILES[p.language];
  const extra = { ...(lang.extraFiles ?? {}) };
  if (type === "function") {
    const harness = buildFunctionHarness(p.language, files, p.grading.testCases);
    files.push(...harness.files);
    entry = harness.entry;
    if (p.language === "javascript") extra["package.json"] = '{ "type": "module" }\n'; // 解答のファイルは ES モジュール
  }

  const dir = mkdtempSync(join(tmpdir(), "dojo-solution-"));
  try {
    for (const f of files) writeFileSync(join(dir, f.name), f.code);
    for (const [name, content] of Object.entries(extra)) writeFileSync(join(dir, name), content);
    for (const [cmd, ...args] of lang.build(files.map((f) => f.name))) {
      const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: 120000 });
      if (r.status !== 0) return { status: "fail", detail: `build failed:\n${(r.stderr || r.stdout || "").trim()}` };
    }
    const limit = Math.max((p.grading.timeLimitMs ?? 2000) * 3, 10000); // ローカルでは起動時間を見込んで緩める
    const [cmd, ...args] = lang.run(entry ?? "");
    const failures = [];
    const failed = (r) =>
      r.error?.code === "ETIMEDOUT" || r.signal ? `timed out (${limit} ms)` : r.status !== 0 ? `exit code ${r.status}\n${(r.stderr || "").trim()}` : null;

    if (type === "io") {
      p.grading.testCases.forEach((tc, i) => {
        const name = tc.name ?? `#${i + 1}`;
        const r = spawnSync(cmd, args, { cwd: dir, input: tc.input, encoding: "utf8", timeout: limit });
        const why = failed(r);
        if (why) failures.push(`${name}: ${why}`);
        else if (normalizeOutput(r.stdout) !== normalizeOutput(tc.expectedOutput)) {
          failures.push(`${name}: output differs\n  expected: ${JSON.stringify(tc.expectedOutput)}\n  actual:   ${JSON.stringify(r.stdout)}`);
        }
      });
    } else {
      const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: limit * p.grading.testCases.length });
      const why = failed(r);
      if (why) return { status: "fail", detail: why };
      const results = parseHarnessOutput(r.stdout);
      p.grading.testCases.forEach((tc, i) => {
        const name = tc.name ?? `#${i + 1}`;
        const actual = results.get(i);
        if (actual === undefined) failures.push(`${name}: no result`);
        else if (!sameResult(actual, tc.expected)) {
          failures.push(`${name}: return value differs\n  call:     ${tc.call}\n  expected: ${tc.expected}\n  actual:   ${actual}`);
        }
      });
    }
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
