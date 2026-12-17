#!/usr/bin/env node
// テンプレートの動作確認。
// 1. テンプレートの .dojo/schema が packages/schema と一致していること
// 2. 空のテンプレートが検証を通ること
// 3. テンプレートに tools/fixtures/problem-repo の問題を足したものが、検証と解答チェックを通ること
// 4. 進捗管理リポジトリのテンプレートの道具が、tools/fixtures/progress-repo の1週間分で正しく動くこと
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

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

// ---- 進捗管理リポジトリ ------------------------------------------------------
const progressTemplate = join(root, "templates", "progress-repo");
const progressFixture = join(root, "tools", "fixtures", "progress-repo");
const tool = join(progressTemplate, ".dojo/tools/progress.mjs");

step("empty progress-repo template validates", "node", [tool, "check", "--repo", progressTemplate]);
step("examples in progress-repo AGENTS.md validate", "node", [
  join(root, "tools", "check-agents-examples.mjs"),
  join(progressTemplate, "AGENTS.md"),
  join(progressTemplate, ".dojo/schema/src/node.js"),
]);
step("sample week of progress and its review pass the checks", "node", [tool, "check", "--repo", progressFixture]);

function check(title, ok) {
  console.log(`${ok ? "ok  " : "FAIL"}  ${title}`);
  if (!ok) failed++;
}
function run(args) {
  return spawnSync("node", [tool, ...args], { encoding: "utf8" });
}
{
  console.log("\n== progress tool output");
  const md = readFileSync(join(progressTemplate, "AGENTS.md"), "utf8");
  const example = md.match(/`reviews\/2026-W50.json`[^\n]*\n\n```json\n([\s\S]*?)^```$/m)?.[1];
  const review = JSON.parse(readFileSync(join(progressFixture, "reviews/2026-W50.json"), "utf8"));
  check("AGENTS.md example review is the sample review", example !== undefined && isDeepStrictEqual(JSON.parse(example), review));

  const week = JSON.parse(run(["week", "2026-W50", "--repo", progressFixture]).stdout);
  check("week stats match the sample review", isDeepStrictEqual(week.stats, review.stats));
  check("week period matches the sample review", isDeepStrictEqual(week.period, review.period));
  check("week lists 13 entries and 7 days", week.entries.length === 13 && week.days.length === 7);
  check("suggested problems are within the target", (() => {
    const n = review.nextWeek.suggestedProblems.reduce((a, p) => a + (p.count ?? 1), 0);
    return n >= week.suggestedProblemTarget.min && n <= week.suggestedProblemTarget.max;
  })());
  const lastWeek = JSON.parse(run(["week", "--repo", progressFixture, "--today", "2026-12-14"]).stdout);
  check("week defaults to the previous ISO week", lastWeek.week === "2026-W50");

  const day = JSON.parse(run(["day", "2026-12-12", "--repo", progressFixture]).stdout);
  check("day summary counts entries and goal", day.exists && day.solved === 4 && day.dailyGoal === 3 && day.goalCount === 0 && day.goalMet === false);
  const first = JSON.parse(run(["day", "2026-12-09", "--repo", progressFixture]).stdout);
  check("day summary counts first attempts toward the goal", first.solved === 3 && first.goalCount === 3 && first.goalMet === true);
  check("day summary counts the streak", day.streak === 2);
  const missing = JSON.parse(run(["day", "2026-12-10", "--repo", progressFixture]).stdout);
  check("day without a file takes the goal and timezone from the day before", !missing.exists && missing.dailyGoal === 3 && missing.timezone === "Asia/Tokyo" && missing.goalMet === false);
}

// git の履歴と比べる検査。テンプレートに1週間分を入れたリポジトリを作り、変更を加えて確かめる。
const repo = mkdtempSync(join(tmpdir(), "progress-repo-"));
try {
  cpSync(progressTemplate, repo, { recursive: true });
  cpSync(progressFixture, repo, { recursive: true });
  const git = (...args) => spawnSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  const file = (rel) => join(repo, rel);
  const read = (rel) => JSON.parse(readFileSync(file(rel), "utf8"));
  const write = (rel, data) => writeFileSync(file(rel), JSON.stringify(data, null, 2) + "\n");
  const reset = () => git("checkout", "-q", "--", ".");
  const expect = (title, mutate, ok, pattern) => {
    mutate();
    const r = run(["check", "--base", "HEAD", "--repo", repo]);
    const out = r.stdout + r.stderr;
    check(title, (r.status === 0) === ok && (!pattern || pattern.test(out)));
    if ((r.status === 0) !== ok) console.log(out);
    reset();
  };

  expect("daily check written by the AI passes", () => {
    const d = read("progress/2026-12-09.json");
    d.dailyCheck = { checkedAt: "2026-12-09T23:30:00+09:00", checkedBy: "claude-code", goalMet: true, comment: "3問で目標達成です。" };
    write("progress/2026-12-09.json", d);
  }, true);
  expect("a changed entry is rejected", () => {
    const d = read("progress/2026-12-12.json");
    d.entries[3].understanding = 5;
    write("progress/2026-12-12.json", d);
  }, false, /entry 3 .* was changed/);
  expect("a removed entry is rejected", () => {
    const d = read("progress/2026-12-12.json");
    d.entries.pop();
    write("progress/2026-12-12.json", d);
  }, false, /was removed/);
  expect("a deleted progress file is rejected", () => rmSync(file("progress/2026-12-07.json")), false, /was deleted/);
  expect("wrong stats in a new review are rejected", () => {
    const r = read("reviews/2026-W50.json");
    r.stats.totalSolved = 14;
    r.stats.byLanguage.java = 11;
    write("reviews/2026-W50.json", r);
  }, false, /totalSolved is 14 but should be 13/);
  expect("evidence that points to no entry is rejected", () => {
    const r = read("reviews/2026-W50.json");
    r.weaknesses[0].evidence[0].date = "2026-12-08";
    r.weaknesses[0].evidence[0].problemId = "java-stream-word-count";
    write("reviews/2026-W50.json", r);
  }, false, /no entry for/);
  expect("memo evidence for an entry without a memo is rejected", () => {
    const r = read("reviews/2026-W50.json");
    r.strengths[0].evidence[0] = { ...r.strengths[0].evidence[0], kind: "memo", date: "2026-12-09", problemId: "javascript-array-chunk" };
    write("reviews/2026-W50.json", r);
  }, false, /has no memo/);
  expect("a late entry pushed after the review only warns", () => {
    const d = read("progress/2026-12-13.json");
    d.entries.push({ ...read("progress/2026-12-12.json").entries[0], startedAt: "2026-12-13T12:00:00Z", finishedAt: "2026-12-13T12:10:00Z" });
    d.dailyCheck.goalMet = false;
    write("progress/2026-12-13.json", d);
  }, true, /WARN {2}reviews\/2026-W50.json: progress\/ changed after this review was written/);

  // 採否は画面が書く。決まった後に AI が書き換えたら止める。
  const accepted = read("reviews/2026-W50.json");
  accepted.decision = { status: "accepted", decidedAt: "2026-12-14T08:00:00+09:00" };
  write("reviews/2026-W50.json", accepted);
  git("commit", "-q", "-am", "accept");
  expect("a decided review keeps its decision", () => {
    const r = read("reviews/2026-W50.json");
    r.decision = { status: "pending", decidedAt: null };
    write("reviews/2026-W50.json", r);
  }, false, /decision was changed/);
} finally {
  rmSync(repo, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} template check(s) failed` : "\nall template checks passed");
process.exit(failed ? 1 : 0);
