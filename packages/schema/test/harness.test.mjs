// harness.js の出力の読み取りを確かめる（実際の言語での実行は tools/test-templates.mjs で確かめる）。
import assert from "node:assert/strict";
import { buildFunctionHarness, parseHarnessOutput, RESULT_MARK, sameResult } from "../src/harness.js";

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const out = ["ignored line", `${RESULT_MARK}0\t${b64("[4, 16]")}`, `${RESULT_MARK}1\t${b64('"改行\\nあり"')}`, `${RESULT_MARK}2\t${b64("!java.lang.ArithmeticException: / by zero")}`].join("\n");
const r = parseHarnessOutput(out);
assert.equal(r.get(0), "[4, 16]");
assert.equal(r.get(1), '"改行\\nあり"');
assert.equal(r.get(2), "!java.lang.ArithmeticException: / by zero");
assert.equal(r.size, 3);

assert.ok(sameResult(" [1] \n", "[1]"));
assert.ok(!sameResult("[1, 2]", "[1,2]"));

const java = buildFunctionHarness("java", [], [{ call: "Solution.f(\n  1)" }]);
assert.equal(java.entry, "DojoHarness");
assert.match(java.files[0].code, /check\(0, \(\) -> \(Object\) \(Solution\.f\( 1\)\)\);/);
assert.throws(() => buildFunctionHarness("c", [], []), /not supported/);
console.log("harness tests passed");
