// 書き方の決まり（grading.rules）を確かめる。リファクタリングの問題で「if は1個まで」のような条件を課す。
// 決まりは正規表現が「何回出てくるか」で表す。コメントと文字列・文字リテラルの中は数えない。
// fs を使わない純粋な関数だけを置き、ブラウザ（道場の採点）と Node（模範解答の確認）の両方から使う。

/** パターンと調べるコードの大きさの上限（正規表現の暴走で画面が固まるのを防ぐ）。 */
export const RULE_PATTERN_MAX = 200;
export const RULE_CODE_MAX = 200_000;

const LINE_COMMENT = { python: "#" };

/**
 * コメントと文字列・文字リテラルを空白に置き換える。改行は残すので、行の数は変わらない。
 * Java・C・C++・C#・JavaScript は // と /* *\/ と "…" '…'（JavaScript は `…` も）、Python は # と "…" '…'（三重引用符を含む）。
 */
export function stripCommentsAndStrings(language, code) {
  const out = [];
  const blank = (s) => s.replace(/[^\n]/g, " ");
  const python = language === "python";
  const lineComment = LINE_COMMENT[language] ?? "//";
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    if (code.startsWith(lineComment, i)) {
      const end = code.indexOf("\n", i);
      const stop = end < 0 ? n : end;
      out.push(blank(code.slice(i, stop)));
      i = stop;
    } else if (!python && code.startsWith("/*", i)) {
      const end = code.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out.push(blank(code.slice(i, stop)));
      i = stop;
    } else if (c === '"' || c === "'" || (c === "`" && language === "javascript")) {
      // Java のテキストブロックと Python の三重引用符
      const triple = (python || language === "java") && code.startsWith(c.repeat(3), i);
      const quote = triple ? c.repeat(3) : c;
      let j = i + quote.length;
      while (j < n) {
        if (code[j] === "\\") {
          j += 2;
          continue;
        }
        if (code.startsWith(quote, j)) {
          j += quote.length;
          break;
        }
        if (!triple && c !== "`" && code[j] === "\n") break; // 閉じていない文字列は行末まで
        j++;
      }
      out.push(blank(code.slice(i, Math.min(j, n))));
      i = Math.min(j, n);
    } else {
      out.push(c);
      i++;
    }
  }
  return out.join("");
}

/** 決まりの正規表現を作る。作れなければ null。 */
export function compileRule(rule) {
  if (typeof rule.pattern !== "string" || rule.pattern.length === 0 || rule.pattern.length > RULE_PATTERN_MAX) return null;
  try {
    return new RegExp(rule.pattern, "gu");
  } catch {
    return null;
  }
}

/**
 * 決まりを確かめる。調べるのは書き換えるファイル（読み取り専用でないもの）だけ。
 * @param {string} language
 * @param {{name: string, code: string}[]} files 書き換えるファイル
 * @param {{pattern: string, min?: number, max?: number, message: string}[]} rules
 * @returns {{message: string, count: number, min?: number, max?: number, ok: boolean}[]} 決まりごとの結果（並びは rules と同じ）
 */
export function checkRules(language, files, rules) {
  const code = files.map((f) => stripCommentsAndStrings(language, f.code.slice(0, RULE_CODE_MAX))).join("\n");
  return rules.map((rule) => {
    const re = compileRule(rule);
    const count = re ? (code.match(re) ?? []).length : 0;
    const ok = !!re && (rule.min === undefined || count >= rule.min) && (rule.max === undefined || count <= rule.max);
    return { message: rule.message, count, min: rule.min, max: rule.max, ok };
  });
}
