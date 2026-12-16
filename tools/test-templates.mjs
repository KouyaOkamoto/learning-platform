#!/usr/bin/env node
// テンプレートの動作確認。
// 1. テンプレートの .dojo/schema が packages/schema と一致していること
// 2. 空のテンプレートが検証を通ること
// 3. テンプレートに tools/fixtures/problem-repo の問題を足したものが、検証と解答チェックを通ること
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const template = join(root, "templates", "problem-repo");
let failed = 0;

function step(title, cmd, args, { cwd = root, expectFailure = false } = {}) {
  console.log(`\n== ${title}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if ((r.status !== 0) !== expectFailure) {
    failed++;
    console.log(`FAIL  ${title}`);
  }
}

step("templates are in sync", "node", [join(root, "tools", "sync-templates.mjs"), "--check"]);
step("empty problem-repo template validates", "node", [join(template, ".dojo/schema/bin/validate.mjs"), "--repo", template]);

// AGENTS.md に載せた記入例（```json の問題と manifest）が検証を通ること。
step("examples in AGENTS.md validate", "node", [
  join(root, "tools", "check-agents-examples.mjs"),
  join(template, "AGENTS.md"),
  join(template, ".dojo/schema/src/node.js"),
]);

// テンプレートの複製に記入例の問題を足して確かめる。依存はルートの node_modules から解決される。
const work = mkdtempSync(join(tmpdir(), "problem-repo-"));
try {
  cpSync(template, work, { recursive: true });
  cpSync(join(root, "tools", "fixtures", "problem-repo"), work, { recursive: true });
  // 複製先は root の外なので、検証ツールは root 側のもの（中身は同一）を使う。
  step("sample problem repo validates", "node", [join(template, ".dojo/schema/bin/validate.mjs"), "--repo", work]);
  const problems = readdirSync(join(work, "problems"), { recursive: true })
    .filter((p) => String(p).endsWith(".json"))
    .map((p) => join(work, "problems", String(p)));
  const checker = join(template, ".dojo/tools/check-solutions.mjs");
  step("sample model solutions pass their test cases", "node", [checker, ...problems]);

  // 初期コードを模範解答にした問題は、どれも解答チェックで落ちなければならない（チェックが素通りしていないか）。
  for (const file of problems) {
    const p = JSON.parse(readFileSync(file, "utf8"));
    if (p.grading.type === "self") continue;
    p.solution.files = p.files.filter((f) => !f.readOnly).map((f) => ({ name: f.name, code: f.code || " " }));
    const broken = file.replace(/\.json$/, ".starter.json");
    writeFileSync(broken, JSON.stringify(p));
    step(`starter code of ${p.id} is rejected`, "node", [checker, broken], { expectFailure: true });
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} template check(s) failed` : "\nall template checks passed");
process.exit(failed ? 1 : 0);
