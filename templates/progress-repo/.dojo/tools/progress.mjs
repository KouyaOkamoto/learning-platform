#!/usr/bin/env node
// 進捗管理リポジトリの道具。AIエージェントが日次チェックと週次総評に使う。
//
//   node .dojo/tools/progress.mjs day [YYYY-MM-DD]     その日の記録の要約（日次チェック用）。省略時は今日
//   node .dojo/tools/progress.mjs week [YYYY-Www]      その週の統計と記録の一覧（週次総評用）。省略時は先週
//   node .dojo/tools/progress.mjs check [--base <ref>] 検証する。--base を付けると、その版から記録が消えたり
//                                                       書き換えられたりしていないかも確かめる
//
// 共通のオプション:
//   --repo <dir>       リポジトリの場所（省略時はこのファイルの2つ上）
//   --timezone <tz>    「今日」「先週」を決めるタイムゾーン（省略時は最新の進捗ファイルのもの、なければ UTC）
//   --today <date>     「今日」を固定する（テスト用）
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  addDays,
  computeWeekStats,
  diffWeekStats,
  entryKey,
  goalCount,
  isoWeekOf,
  suggestedProblemCount,
  weekDates,
} from "../schema/src/stats.js";

const here = dirname(fileURLToPath(import.meta.url));
const { positional, options } = parseArgs(process.argv.slice(2));
const repo = options.repo ?? join(here, "..", "..");
const [command, target] = positional;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = /^\d{4}-W\d{2}$/;

try {
  if (command === "day") printJson(daySummary(target ?? today()));
  else if (command === "week") printJson(weekSummary(target ?? isoWeekOf(addDays(today(), -7))));
  else if (command === "check") process.exit(check(options.base));
  else usage();
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(2);
}

function usage() {
  console.error("usage: progress.mjs day [YYYY-MM-DD] | week [YYYY-Www] | check [--base <ref>]  [--repo <dir>] [--timezone <tz>]");
  process.exit(2);
}

function parseArgs(args) {
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const m = args[i].match(/^--(repo|timezone|today|base)$/);
    if (m) {
      if (args[i + 1] === undefined) usage();
      options[m[1]] = args[++i];
    } else if (args[i].startsWith("--")) usage();
    else positional.push(args[i]);
  }
  return { positional, options };
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

// ---- 進捗ファイルの読み込み -------------------------------------------------

/** progress/ の日付の一覧（古い順）。 */
function progressDates() {
  const dir = join(repo, "progress");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => f.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1])
    .filter(Boolean)
    .sort();
}

/** その日の進捗ファイル。なければ null。壊れていれば例外（先に check で直す）。 */
function readDay(date) {
  const path = join(repo, "progress", `${date}.json`);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`progress/${date}.json is not valid JSON (${err.message}). Run \`progress.mjs check\`.`);
  }
}

/** 最新の進捗ファイル（before より前に限る）。 */
function latestDay(before = "9999-12-31") {
  const date = progressDates().filter((d) => d < before).pop();
  return date ? readDay(date) : null;
}

function timezone() {
  return options.timezone ?? latestDay()?.timezone ?? "UTC";
}

/** タイムゾーンで見た今日の日付。 */
function today() {
  if (options.today) {
    if (!DATE.test(options.today)) throw new Error(`--today must be YYYY-MM-DD: ${options.today}`);
    return options.today;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** AI が読みやすい形にした記録（コードは含めない。必要なら進捗ファイルを直接読む）。 */
function entryView(e, date) {
  return {
    ...(date ? { date } : {}),
    repository: e.problem.repository,
    problemId: e.problem.id,
    title: e.problem.title,
    language: e.problem.language,
    difficulty: e.problem.difficulty,
    tags: e.problem.tags,
    gradingType: e.gradingType,
    result: e.result,
    understanding: e.understanding,
    attempts: e.attempts,
    hintsUsed: e.hintsUsed,
    minutes: Math.round(e.durationSeconds / 60),
    memo: e.memo,
    files: e.files.map((f) => f.name),
  };
}

// ---- day ---------------------------------------------------------------------

function daySummary(date) {
  if (!DATE.test(date)) throw new Error(`date must be YYYY-MM-DD: ${date}`);
  const day = readDay(date);
  const base = day ?? latestDay(date);
  const dailyGoal = base?.dailyGoal ?? null;
  const solved = day?.entries.length ?? 0;
  const counted = goalCount(day?.entries ?? []);
  const recent = [];
  for (let i = 6; i >= 1; i--) {
    const d = addDays(date, -i);
    recent.push({ date: d, solved: readDay(d)?.entries.length ?? 0 });
  }
  return {
    date,
    file: `progress/${date}.json`,
    exists: day !== null,
    timezone: day?.timezone ?? base?.timezone ?? timezone(),
    dailyGoal,
    solved,
    goalCount: counted,
    goalMet: dailyGoal === null ? null : counted >= dailyGoal,
    dailyCheck: day?.dailyCheck ?? null,
    entries: (day?.entries ?? []).map((e) => entryView(e)),
    previousSixDays: recent,
    streak: streakUntil(date),
  };
}

/** その日までの連続学習日数（その日に記録がなければ前日まで）。 */
function streakUntil(date) {
  let d = (readDay(date)?.entries.length ?? 0) > 0 ? date : addDays(date, -1);
  let n = 0;
  while ((readDay(d)?.entries.length ?? 0) > 0) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

// ---- week --------------------------------------------------------------------

function weekSummary(week) {
  if (!WEEK.test(week)) throw new Error(`week must be YYYY-Www: ${week}`);
  const dates = weekDates(week);
  if (!dates) throw new Error(`${week} does not exist`);
  const days = dates.map((date) => ({ date, file: readDay(date) }));
  const present = days.filter((d) => d.file).map((d) => ({ date: d.date, entries: d.file.entries }));
  const latest = latestDay(addDays(dates[6], 1));
  const dailyGoal = latest?.dailyGoal ?? 3;
  const previousWeek = isoWeekOf(addDays(dates[0], -7));
  const previous = readReview(previousWeek);
  return {
    week,
    file: `reviews/${week}.json`,
    exists: existsSync(join(repo, "reviews", `${week}.json`)),
    period: { start: dates[0], end: dates[6], timezone: days.find((d) => d.file)?.file.timezone ?? latest?.timezone ?? timezone() },
    stats: computeWeekStats(present),
    dailyGoal,
    suggestedProblemTarget: { total: dailyGoal * 7, min: Math.round(dailyGoal * 7 * 0.7), max: Math.round(dailyGoal * 7 * 1.3) },
    days: days.map(({ date, file }) => ({
      date,
      solved: file?.entries.length ?? 0,
      goalCount: file ? goalCount(file.entries) : 0,
      goalMet: file ? goalCount(file.entries) >= file.dailyGoal : false,
      dailyCheckComment: file?.dailyCheck?.comment ?? null,
    })),
    entries: present.flatMap((d) => d.entries.map((e) => entryView(e, d.date))),
    previousReview: previous && {
      week: previousWeek,
      file: `reviews/${previousWeek}.json`,
      policy: previous.nextWeek.policy,
      suggestedProblems: previous.nextWeek.suggestedProblems.map((p) => `${p.language} / ${p.title} ×${p.count ?? 1}`),
      weaknesses: previous.weaknesses.map((w) => w.title),
      decision: previous.decision,
    },
  };
}

function readReview(week) {
  const path = join(repo, "reviews", `${week}.json`);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// ---- check -------------------------------------------------------------------

function check(base) {
  let failed = 0;
  const fail = (msg) => {
    failed++;
    console.log(`FAIL  ${msg}`);
  };

  // 1. スキーマと整合性
  const r = spawnSync(process.execPath, [join(here, "..", "schema", "bin", "validate.mjs"), "--repo", repo], { stdio: "inherit" });
  if (r.status !== 0) failed++;

  // 2. 総評の統計と根拠が、進捗ファイルと合っているか。
  //    --base のときは、その版から変わった総評だけを厳しく見る。総評を書いた後に道場が過去の日の記録を
  //    プッシュすると（オフラインだった分など）統計はずれるが、それは総評の誤りではないので警告にとどめる。
  const changed = base ? changedReviews(base) : null;
  const reviewsDir = join(repo, "reviews");
  const reviews = existsSync(reviewsDir) ? readdirSync(reviewsDir).filter((f) => WEEK.test(f.replace(/\.json$/, ""))) : [];
  for (const name of reviews.sort()) {
    const rel = `reviews/${name}`;
    const review = readReview(name.replace(/\.json$/, ""));
    const dates = review && weekDates(review.week);
    if (!review || !dates) continue; // 1 で報告済み
    const days = dates.map((date) => ({ date, entries: readDay(date)?.entries ?? [] }));
    const errors = diffWeekStats(review.stats, computeWeekStats(days));
    const entriesOn = (date) => days.find((d) => d.date === date)?.entries ?? [];
    const evidence = [
      ...review.strengths.flatMap((s, i) => (s.evidence ?? []).map((ev, j) => [`/strengths/${i}/evidence/${j}`, ev])),
      ...review.weaknesses.flatMap((w, i) => w.evidence.map((ev, j) => [`/weaknesses/${i}/evidence/${j}`, ev])),
    ];
    for (const [where, ev] of evidence) {
      const found = entriesOn(ev.date).filter((e) => e.problem.repository === ev.repository && e.problem.id === ev.problemId);
      if (found.length === 0) errors.push(`${where}: no entry for ${ev.repository} ${ev.problemId} on ${ev.date}`);
      else if (ev.kind === "memo" && found.every((e) => e.memo.trim() === "")) errors.push(`${where}: kind is memo but that entry has no memo`);
    }
    if (changed && !changed.has(rel)) {
      if (errors.length) console.log(`WARN  ${rel}: progress/ changed after this review was written (${errors.length} difference(s))`);
    } else {
      for (const e of errors) fail(`${rel}: ${e}`);
      if (errors.length === 0) console.log(`ok    ${rel} matches progress/`);
    }
    const total = suggestedProblemCount(review);
    const goal = latestDay(addDays(dates[6], 1))?.dailyGoal ?? 3;
    if (total < Math.round(goal * 7 * 0.7) || total > Math.round(goal * 7 * 1.3)) {
      console.log(`WARN  ${rel}: ${total} suggested problems; aim for about ${goal * 7} (daily goal ${goal} × 7)`);
    }
  }

  // 3. 前の版から、記録が消えたり書き換えられたりしていないか
  if (base) {
    for (const msg of compareWithBase(base)) fail(msg);
    if (failed === 0) console.log(`ok    no entries or decisions were changed since ${base}`);
  }

  console.log(failed ? `\n${failed} problem(s) found` : "\nall checks passed");
  return failed ? 1 : 0;
}

function git(args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

/** base の版から変わった（または新しく作った）総評のパス。 */
function changedReviews(base) {
  const diff = git(["diff", "--relative", "--name-only", base, "--", "reviews"]).split("\n");
  const untracked = git(["ls-files", "--others", "--exclude-standard", "--", "reviews"]).split("\n");
  return new Set([...diff, ...untracked].filter(Boolean));
}

/** base の版と今のファイルを比べる。道場が足した記録と AI の日次チェックは変わってよい。 */
function compareWithBase(base) {
  const errors = [];
  git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  const files = git(["ls-tree", "-r", "--name-only", base, "--", "progress", "reviews"]).split("\n").filter(Boolean);
  for (const rel of files) {
    const isProgress = /^progress\/\d{4}-\d{2}-\d{2}\.json$/.test(rel);
    const isReview = /^reviews\/\d{4}-W\d{2}\.json$/.test(rel);
    if (!isProgress && !isReview) continue;
    let before;
    try {
      before = JSON.parse(git(["show", `${base}:./${rel}`]));
    } catch {
      continue; // 前の版が壊れていたなら比べようがない
    }
    const path = join(repo, rel);
    if (!existsSync(path)) {
      errors.push(`${rel} was deleted`);
      continue;
    }
    let now;
    try {
      now = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue; // 1 で報告済み
    }
    if (isProgress) {
      const current = new Map((now.entries ?? []).map((e) => [entryKey(e), e]));
      (before.entries ?? []).forEach((e, i) => {
        const after = current.get(entryKey(e));
        if (!after) errors.push(`${rel}: entry ${i} (${e.problem.id}, ${e.finishedAt}) was removed`);
        else if (!isDeepStrictEqual(after, e)) errors.push(`${rel}: entry ${i} (${e.problem.id}, ${e.finishedAt}) was changed`);
      });
    } else if (before.decision && before.decision.status !== "pending" && !isDeepStrictEqual(before.decision, now.decision)) {
      errors.push(`${rel}: decision was changed (only the platform writes it)`);
    }
  }
  return errors;
}
