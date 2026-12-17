// rules.js（書き方の決まり）を確かめる。
import assert from "node:assert/strict";
import { checkRules, compileRule, stripCommentsAndStrings } from "../src/rules.js";
import { semanticCheck } from "../src/checks.js";

// コメントと文字列は数えない。行の数は変わらない
const java = `// if in comment
class A { /* if
  if */ String s = "if \\" if"; char c = 'i'; String t = """
    if
    """;
  int f(int x) { if (x > 0) return 1; return 0; } }`;
const stripped = stripCommentsAndStrings("java", java);
assert.equal(stripped.split("\n").length, java.split("\n").length);
assert.equal((stripped.match(/\bif\b/g) ?? []).length, 1);

const py = `# if
s = "if"  # if
t = '''if
if'''
if s: pass`;
assert.equal((stripCommentsAndStrings("python", py).match(/\bif\b/g) ?? []).length, 1);
assert.equal((stripCommentsAndStrings("javascript", "const a = `if ${1}`; if (a) {}").match(/\bif\b/g) ?? []).length, 1);

const files = [{ name: "A.java", code: java }];
const [ifRule, streamRule, bad] = checkRules("java", files, [
  { pattern: "\\bif\\b", max: 1, message: "if は1個まで" },
  { pattern: "\\.stream\\(\\)", min: 1, message: "stream() を使う" },
  { pattern: "(", max: 0, message: "壊れた正規表現" },
]);
assert.deepEqual(ifRule, { message: "if は1個まで", count: 1, min: undefined, max: 1, ok: true });
assert.equal(streamRule.ok, false);
assert.equal(streamRule.count, 0);
assert.equal(bad.ok, false);
assert.equal(compileRule({ pattern: "x".repeat(201), message: "" }), null);

// 問題の整合性チェック: 正規表現が作れない・min も max もない・min > max
const problem = (rules) => ({
  language: "java",
  files: [{ name: "Main.java", code: "" }],
  solution: { files: [{ name: "Main.java", code: "" }] },
  grading: { type: "io", testCases: [{ input: "", expectedOutput: "" }], rules },
});
assert.deepEqual(semanticCheck("problem", problem([{ pattern: "\\bif\\b", max: 1, message: "m" }])), []);
const errors = semanticCheck("problem", problem([{ pattern: "(", max: 0, message: "m" }, { pattern: "a", message: "m" }, { pattern: "a", min: 2, max: 1, message: "m" }]));
assert.deepEqual(errors, [
  "/grading/rules/0/pattern is not a valid regular expression",
  "/grading/rules/1 needs min or max",
  "/grading/rules/2 min is greater than max",
]);
console.log("rules tests passed");
