// 整合性チェック: JSON Schema では書けない検証。
// fs も Ajv も使わない純粋な関数だけを置き、ブラウザと Node の両方から使う。

import { compileRule } from "./rules.js";
import { goalCount } from "./stats.js";

export const KINDS = ["problem", "manifest", "progress", "review"];

// ファイルサイズの上限（バイト）。巨大なデータを取り込まないための防御。
export const SIZE_LIMITS = {
  problem: 256 * 1024,
  manifest: 1024 * 1024,
  progress: 1024 * 1024,
  review: 512 * 1024,
};

/** Ajv のエラーを読みやすい文字列にする。 */
export function formatAjvErrors(errors) {
  return (errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}${formatParams(e)}`);
}

function formatParams(e) {
  if (e.keyword === "additionalProperties") return ` (${e.params.additionalProperty})`;
  if (e.keyword === "enum") return ` (${e.params.allowedValues.join(", ")})`;
  if (e.keyword === "const") return ` (${JSON.stringify(e.params.allowedValue)})`;
  return "";
}

// 言語ごとに使えるファイルの拡張子。
export const FILE_EXTENSIONS = {
  java: [".java"],
  c: [".c", ".h"],
  cpp: [".cpp", ".hpp", ".h"],
  csharp: [".cs"],
  python: [".py"],
  javascript: [".js"],
};

// 標準入出力（io）の問題で、実行の入口になるファイル。null の言語は、すべてのファイルをまとめてビルドする。
export const IO_ENTRY_FILES = {
  java: "Main.java",
  c: null,
  cpp: null,
  csharp: null,
  python: "main.py",
  javascript: "main.js",
};

// 関数呼び出し（function）の採点に対応している言語。
export const FUNCTION_GRADING_LANGUAGES = ["java", "python", "javascript"];

const basename = (path) => path.replace(/\\/g, "/").split("/").pop() ?? "";

/**
 * スキーマ検証を通ったデータに、整合性チェックをかける。
 * @param {"problem"|"manifest"|"progress"|"review"} kind
 * @param {any} data スキーマ検証済みのデータ
 * @param {string} [path] リポジトリ内の相対パス。ファイル名との整合性チェックに使う。
 * @returns {string[]} エラーメッセージ。空なら合格。
 */
export function semanticCheck(kind, data, path = "") {
  const fn = SEMANTIC_CHECKS[kind];
  if (!fn) throw new Error(`unknown kind: ${kind}`);
  return fn(data, path);
}

/**
 * manifest と問題ファイルの対応を確かめる。
 * @param {any} manifest スキーマ検証済みの manifest
 * @param {Map<string, any>} problemsByPath リポジトリ内パス → 問題データ（構文エラーのものは含めない）
 * @param {Set<string>} [allPaths] 実在する問題ファイルのパス。省略時は problemsByPath のキー
 * @returns {string[]}
 */
export function checkRepoConsistency(manifest, problemsByPath, allPaths = new Set(problemsByPath.keys())) {
  const errors = [];
  const listed = new Set(manifest.problems.map((p) => p.path));
  for (const p of listed) if (!allPaths.has(p)) errors.push(`manifest lists missing file: ${p}`);
  for (const p of allPaths) if (!listed.has(p)) errors.push(`problem file not listed in manifest: ${p}`);
  for (const entry of manifest.problems) {
    const p = problemsByPath.get(entry.path);
    if (!p) continue;
    for (const key of ["id", "language", "title", "difficulty"]) {
      if (p[key] !== entry[key]) errors.push(`manifest ${key} of ${entry.path} differs from the problem file`);
    }
    if (JSON.stringify(p.tags) !== JSON.stringify(entry.tags)) {
      errors.push(`manifest tags of ${entry.path} differ from the problem file`);
    }
  }
  return errors;
}

function checkProblemFiles(p) {
  const errors = [];
  const exts = FILE_EXTENSIONS[p.language] ?? [];
  const seen = new Set();
  p.files.forEach((f, i) => {
    if (!exts.some((e) => f.name.endsWith(e))) errors.push(`/files/${i}/name "${f.name}" must end with ${exts.join(" or ")} for ${p.language}`);
    if (seen.has(f.name)) errors.push(`/files/${i}/name "${f.name}" is duplicated`);
    seen.add(f.name);
  });
  const editable = p.files.filter((f) => !f.readOnly).map((f) => f.name);
  if (editable.length === 0) errors.push("/files must have at least one file that is not readOnly");
  const solved = p.solution.files.map((f) => f.name);
  if (new Set(solved).size !== solved.length) errors.push("/solution/files names must be unique");
  for (const name of editable) {
    if (!solved.includes(name)) errors.push(`/solution/files is missing "${name}"`);
  }
  for (const name of solved) {
    if (!editable.includes(name)) errors.push(`/solution/files "${name}" is not an editable file in /files`);
  }
  return errors;
}

const SEMANTIC_CHECKS = {
  problem(p, path) {
    const errors = [];
    const m = path.replace(/\\/g, "/").match(/(?:^|\/)problems\/([a-z]+)\/([^/]+)\.json$/);
    if (m) {
      if (m[1] !== p.language) errors.push(`/language "${p.language}" does not match directory "${m[1]}"`);
      if (m[2] !== p.id) errors.push(`/id "${p.id}" does not match file name "${m[2]}.json"`);
    }
    errors.push(...checkProblemFiles(p));
    if (p.grading.type !== "self") {
      const names = p.grading.testCases.map((t) => t.name).filter(Boolean);
      if (new Set(names).size !== names.length) errors.push("/grading/testCases names must be unique");
    }
    if (p.grading.type === "io") {
      const entry = IO_ENTRY_FILES[p.language];
      if (entry && !p.files.some((f) => f.name === entry)) errors.push(`/files must include ${entry} for io grading`);
    }
    if (p.grading.type !== "self") {
      (p.grading.rules ?? []).forEach((r, i) => {
        if (!compileRule(r)) errors.push(`/grading/rules/${i}/pattern is not a valid regular expression`);
        if (r.min === undefined && r.max === undefined) errors.push(`/grading/rules/${i} needs min or max`);
        if (r.min !== undefined && r.max !== undefined && r.min > r.max) errors.push(`/grading/rules/${i} min is greater than max`);
      });
    }
    if (p.grading.type === "function" && !FUNCTION_GRADING_LANGUAGES.includes(p.language)) {
      errors.push(`/grading function grading is not supported for ${p.language} yet (supported: ${FUNCTION_GRADING_LANGUAGES.join(", ")})`);
    }
    return errors;
  },

  manifest(mf) {
    const errors = [];
    const seen = new Set();
    mf.problems.forEach((e, i) => {
      const expected = `problems/${e.language}/${e.id}.json`;
      if (e.path !== expected) errors.push(`/problems/${i}/path must be "${expected}"`);
      if (seen.has(e.id)) errors.push(`/problems/${i}/id "${e.id}" is duplicated`);
      seen.add(e.id);
    });
    return errors;
  },

  progress(pr, path) {
    const errors = [];
    const name = basename(path);
    const m = name.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (m && m[1] !== pr.date) errors.push(`/date "${pr.date}" does not match file name "${name}"`);
    pr.entries.forEach((e, i) => {
      if (e.startedAt && Date.parse(e.startedAt) > Date.parse(e.finishedAt)) {
        errors.push(`/entries/${i}/startedAt is after finishedAt`);
      }
      const local = e.problem.repository.startsWith("@");
      if (local && e.problem.commit !== null) {
        errors.push(`/entries/${i}/problem/commit must be null for ${e.problem.repository}`);
      }
      if (!local && e.problem.commit === null) {
        errors.push(`/entries/${i}/problem/commit is required for repository problems`);
      }
    });
    if (pr.dailyCheck) {
      const counted = goalCount(pr.entries);
      if (pr.dailyCheck.goalMet !== counted >= pr.dailyGoal) {
        errors.push(`/dailyCheck/goalMet is ${pr.dailyCheck.goalMet} but ${counted}/${pr.dailyGoal} first attempts recorded`);
      }
    }
    return errors;
  },

  review(rv, path) {
    const errors = [];
    const name = basename(path);
    const m = name.match(/^(\d{4}-W\d{2})\.json$/);
    if (m && m[1] !== rv.week) errors.push(`/week "${rv.week}" does not match file name "${name}"`);

    const monday = isoWeekMonday(rv.week);
    if (monday) {
      const sunday = addDays(monday, 6);
      if (rv.period.start !== monday) errors.push(`/period/start must be ${monday} (Monday of ${rv.week})`);
      if (rv.period.end !== sunday) errors.push(`/period/end must be ${sunday} (Sunday of ${rv.week})`);
    } else {
      errors.push(`/week "${rv.week}" does not exist`);
    }

    const langSum = Object.values(rv.stats.byLanguage).reduce((a, b) => a + b, 0);
    if (langSum !== rv.stats.totalSolved) {
      errors.push(`/stats/byLanguage sums to ${langSum} but totalSolved is ${rv.stats.totalSolved}`);
    }
    if (rv.stats.totalSolved === 0 && rv.stats.averageUnderstanding !== null) {
      errors.push("/stats/averageUnderstanding must be null when totalSolved is 0");
    }
    if (rv.stats.totalSolved > 0 && rv.stats.averageUnderstanding === null) {
      errors.push("/stats/averageUnderstanding is required when totalSolved > 0");
    }

    const inWeek = (d) => d >= rv.period.start && d <= rv.period.end;
    const checkEvidence = (list, where) =>
      (list ?? []).forEach((ev, j) => {
        if (!inWeek(ev.date)) errors.push(`${where}/evidence/${j}/date ${ev.date} is outside ${rv.week}`);
      });
    rv.strengths.forEach((s, i) => checkEvidence(s.evidence, `/strengths/${i}`));
    rv.weaknesses.forEach((w, i) => checkEvidence(w.evidence, `/weaknesses/${i}`));
    return errors;
  },
};

/** ISO週 "YYYY-Www" の月曜日を YYYY-MM-DD で返す。存在しない週なら null。 */
export function isoWeekMonday(week) {
  const m = week.match(/^(\d{4})-W(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const w = Number(m[2]);
  // 1月4日を含む週がその年の第1週。
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7));
  const monday = new Date(week1Monday);
  monday.setUTCDate(week1Monday.getUTCDate() + (w - 1) * 7);
  // 求めた月曜日の木曜日が同じ年に属していなければ、その週は存在しない（例: 52週しかない年のW53）。
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  if (thursday.getUTCFullYear() !== year) return null;
  return monday.toISOString().slice(0, 10);
}

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * 自動採点（io）で出力を比べるための正規化。道場の採点と問題リポジトリの解答チェックで同じ規則を使う。
 * 改行コードを LF にそろえ、各行末の空白と末尾の空行を無視する。
 * @param {string} s
 */
export function normalizeOutput(s) {
  return s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n+$/, "");
}
