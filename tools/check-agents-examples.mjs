#!/usr/bin/env node
// テンプレートの AGENTS.md に載せた記入例（```json の問題・manifest・進捗・総評）が検証を通るかを確かめる。
//   node tools/check-agents-examples.mjs <AGENTS.md> <検証ツールの src/node.js>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [mdPath, nodeJs] = process.argv.slice(2);
const { createValidator } = await import(pathToFileURL(nodeJs).href);
const { validate } = createValidator();
const md = readFileSync(mdPath, "utf8");
let checked = 0;
let bad = 0;
// リストの中に字下げして置いた例も読む。
for (const [, indent, raw] of md.matchAll(/^( *)```json\n([\s\S]*?)^\1```$/gm)) {
  const block = raw.split("\n").map((line) => line.slice(indent.length)).join("\n");
  if (!block.trim().startsWith("{")) continue;
  const d = JSON.parse(block);
  if (d.schemaVersion === undefined) continue; // 断片（grading だけなど）は対象外
  const kind = d.problems ? "manifest" : d.entries ? "progress" : d.week ? "review" : "problem";
  const path = {
    problem: `problems/${d.language}/${d.id}.json`,
    manifest: "dojo-manifest.json",
    progress: `progress/${d.date}.json`,
    review: `reviews/${d.week}.json`,
  }[kind];
  const errors = validate(kind, d, { path });
  checked++;
  if (errors.length) bad++;
  console.log(`${errors.length ? "FAIL" : "ok  "}  ${kind} ${d.id ?? d.date ?? d.week ?? ""}${errors.length ? "\n      " + errors.join("\n      ") : ""}`);
}
if (checked === 0) {
  console.log("FAIL  no examples found");
  process.exit(1);
}
process.exit(bad ? 1 : 0);
