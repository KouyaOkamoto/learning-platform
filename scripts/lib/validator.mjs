// 共通スキーマによる検証と、スキーマだけでは書けない整合性チェック。
// 道場アプリ・テンプレートのGitHub Actions・テストのすべてがこのモジュールを使う。
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export const KINDS = ["problem", "manifest", "progress", "review"];

// ファイルサイズの上限（バイト）。巨大なデータを取り込まないための防御。
export const SIZE_LIMITS = {
  problem: 256 * 1024,
  manifest: 1024 * 1024,
  progress: 1024 * 1024,
  review: 512 * 1024,
};

const DEFAULT_SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "schemas");

export function createValidator(schemaDir = DEFAULT_SCHEMA_DIR) {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const compiled = {};
  for (const kind of KINDS) {
    const schema = JSON.parse(readFileSync(join(schemaDir, `${kind}.schema.json`), "utf8"));
    compiled[kind] = ajv.compile(schema);
  }

  /**
   * データを検証する。
   * @param {string} kind problem | manifest | progress | review
   * @param {unknown} data パース済みのJSON
   * @param {{ path?: string }} [opts] path はリポジトリ内の相対パス。ファイル名との整合性チェックに使う。
   * @returns {string[]} エラーメッセージ。空なら合格。
   */
  function validate(kind, data, opts = {}) {
    const fn = compiled[kind];
    if (!fn) throw new Error(`unknown kind: ${kind}`);
    if (!fn(data)) {
      return fn.errors.map((e) => `${e.instancePath || "/"} ${e.message}${formatParams(e)}`);
    }
    return SEMANTIC_CHECKS[kind](data, opts.path ?? "");
  }

  /** ファイルを読み、サイズ・JSON構文・スキーマ・整合性をまとめて検証する。 */
  function validateFile(kind, filePath, opts = {}) {
    const size = statSync(filePath).size;
    if (size > SIZE_LIMITS[kind]) {
      return [`file too large: ${size} bytes (limit ${SIZE_LIMITS[kind]})`];
    }
    let data;
    try {
      data = JSON.parse(readFileSync(filePath, "utf8"));
    } catch (err) {
      return [`invalid JSON: ${err.message}`];
    }
    return validate(kind, data, { path: opts.path ?? filePath });
  }

  return { validate, validateFile };
}

function formatParams(e) {
  if (e.keyword === "additionalProperties") return ` (${e.params.additionalProperty})`;
  if (e.keyword === "enum") return ` (${e.params.allowedValues.join(", ")})`;
  if (e.keyword === "const") return ` (${JSON.stringify(e.params.allowedValue)})`;
  return "";
}

// ---- 整合性チェック ----

const SEMANTIC_CHECKS = {
  problem(p, path) {
    const errors = [];
    const m = path.replace(/\\/g, "/").match(/(?:^|\/)problems\/([a-z]+)\/([^/]+)\.json$/);
    if (m) {
      if (m[1] !== p.language) errors.push(`/language "${p.language}" does not match directory "${m[1]}"`);
      if (m[2] !== p.id) errors.push(`/id "${p.id}" does not match file name "${m[2]}.json"`);
    }
    if (p.grading.type === "io") {
      const names = p.grading.testCases.map((t) => t.name).filter(Boolean);
      if (new Set(names).size !== names.length) errors.push("/grading/testCases names must be unique");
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
      const solved = pr.entries.length;
      if (pr.dailyCheck.goalMet !== solved >= pr.dailyGoal) {
        errors.push(`/dailyCheck/goalMet is ${pr.dailyCheck.goalMet} but ${solved}/${pr.dailyGoal} entries recorded`);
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
