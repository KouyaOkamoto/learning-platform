#!/usr/bin/env node
// schemas/examples の記入例でスキーマを確かめる。
//   valid/<kind>/...    すべて検証を通ること
//   invalid/<kind>/...  すべて弾かれ、expected.json に書いたエラーが出ること
// <kind> の下のパスは、リポジトリ内のパスとして整合性チェックに渡す。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { KINDS, createValidator } from "./lib/validator.mjs";

const root = join(fileURLToPath(import.meta.url), "..", "..", "schemas", "examples");
const { validateFile } = createValidator();
const expected = JSON.parse(readFileSync(join(root, "invalid", "expected.json"), "utf8"));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : name.endsWith(".json") ? [p] : [];
  });
}

let failures = 0;
let count = 0;
const fail = (msg) => {
  failures++;
  console.log(`FAIL  ${msg}`);
};

for (const group of ["valid", "invalid"]) {
  for (const kind of KINDS) {
    const kindDir = join(root, group, kind);
    for (const file of walk(kindDir)) {
      count++;
      const repoPath = relative(kindDir, file);
      const key = `${kind}/${repoPath}`.replace(/\\/g, "/");
      const errors = validateFile(kind, file, { path: repoPath });
      if (group === "valid") {
        if (errors.length) fail(`${group}/${key} should pass:\n        ${errors.join("\n        ")}`);
        else console.log(`ok    ${group}/${key}`);
        continue;
      }
      const exp = expected[key];
      if (!exp) {
        fail(`${group}/${key} has no entry in invalid/expected.json`);
      } else if (errors.length === 0) {
        fail(`${group}/${key} should be rejected (${exp.reason})`);
      } else if (!errors.some((e) => e.includes(exp.expect))) {
        fail(`${group}/${key} rejected for another reason. expected "${exp.expect}", got:\n        ${errors.join("\n        ")}`);
      } else {
        console.log(`ok    ${group}/${key}  (${exp.reason})`);
      }
    }
  }
}

for (const key of Object.keys(expected)) {
  try {
    statSync(join(root, "invalid", key));
  } catch {
    fail(`invalid/expected.json lists missing file ${key}`);
  }
}

console.log(`\n${count} examples, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
