#!/usr/bin/env node
// テンプレートの AGENTS.md に載せた記入例（```json の問題と manifest）が検証を通るかを確かめる。
//   node tools/check-agents-examples.mjs <AGENTS.md> <検証ツールの src/node.js>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [mdPath, nodeJs] = process.argv.slice(2);
const { createValidator } = await import(pathToFileURL(nodeJs).href);
const { validate } = createValidator();
const md = readFileSync(mdPath, "utf8");
let checked = 0;
let bad = 0;
for (const [, block] of md.matchAll(/^```json\n([\s\S]*?)^```$/gm)) {
  if (!block.trim().startsWith("{")) continue;
  const d = JSON.parse(block);
  if (d.schemaVersion === undefined) continue; // 断片（grading だけなど）は対象外
  const kind = d.problems ? "manifest" : "problem";
  const path = kind === "problem" ? `problems/${d.language}/${d.id}.json` : "dojo-manifest.json";
  const errors = validate(kind, d, { path });
  checked++;
  if (errors.length) bad++;
  console.log(`${errors.length ? "FAIL" : "ok  "}  ${kind} ${d.id ?? ""}${errors.length ? "\n      " + errors.join("\n      ") : ""}`);
}
if (checked === 0) {
  console.log("FAIL  no examples found");
  process.exit(1);
}
process.exit(bad ? 1 : 0);
