#!/usr/bin/env node
// テンプレートの動作確認。
// 1. テンプレートの .dojo/schema が packages/schema と一致していること
// 2. 空のテンプレートが検証を通ること
// 3. テンプレートに tools/fixtures/problem-repo の問題を足したものが、検証と解答チェックを通ること
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const template = join(root, "templates", "problem-repo");
let failed = 0;

function step(title, cmd, args, cwd = root) {
  console.log(`\n== ${title}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0) {
    failed++;
    console.log(`FAIL  ${title}`);
  }
}

step("templates are in sync", "node", [join(root, "tools", "sync-templates.mjs"), "--check"]);
step("empty problem-repo template validates", "node", [join(template, ".dojo/schema/bin/validate.mjs"), "--repo", template]);

// テンプレートの複製に記入例の問題を足して確かめる。依存はルートの node_modules から解決される。
const work = mkdtempSync(join(tmpdir(), "problem-repo-"));
try {
  cpSync(template, work, { recursive: true });
  cpSync(join(root, "tools", "fixtures", "problem-repo"), work, { recursive: true });
  // 複製先は root の外なので、検証ツールは root 側のもの（中身は同一）を使う。
  step("sample problem repo validates", "node", [join(template, ".dojo/schema/bin/validate.mjs"), "--repo", work]);
  step("sample model solutions pass their test cases", "node", [join(template, ".dojo/tools/check-solutions.mjs"), ...["c/c-reverse-array", "java/java-stream-word-count", "java/java-stream-average-by-dept", "java/java-stream-refactor-loop", "python/python-dict-word-freq"].map((p) => join(work, "problems", `${p}.json`))]);
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} template check(s) failed` : "\nall template checks passed");
process.exit(failed ? 1 : 0);
