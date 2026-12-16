// ビルド時に生成した検証関数が、packages/schema の記入例に対して Node 版と同じ判定をすることを確かめる。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAndValidate, type Kind } from ".";

const examples = join(__dirname, "../../../../packages/schema/examples");
const expected: Record<string, { expect: string; reason: string }> = JSON.parse(
  readFileSync(join(examples, "invalid/expected.json"), "utf8"),
);
const KINDS: Kind[] = ["problem", "manifest", "progress", "review"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : n.endsWith(".json") ? [p] : [];
  });
}

describe.each(KINDS)("%s examples", (kind) => {
  for (const file of walk(join(examples, "valid", kind))) {
    const path = relative(join(examples, "valid", kind), file);
    it(`accepts valid/${kind}/${path}`, () => {
      const r = parseAndValidate(kind, readFileSync(file, "utf8"), path);
      expect(r.ok ? [] : r.errors).toEqual([]);
    });
  }
  for (const file of walk(join(examples, "invalid", kind))) {
    const path = relative(join(examples, "invalid", kind), file);
    const exp = expected[`${kind}/${path}`]!;
    it(`rejects invalid/${kind}/${path} (${exp.reason})`, () => {
      const r = parseAndValidate(kind, readFileSync(file, "utf8"), path);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join("\n")).toContain(exp.expect);
    });
  }
});

describe("parseAndValidate", () => {
  it("rejects broken JSON", () => {
    const r = parseAndValidate("manifest", "{", "dojo-manifest.json");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/invalid JSON/);
  });
  it("rejects files over the size limit before parsing", () => {
    const r = parseAndValidate("problem", `"${"x".repeat(300 * 1024)}"`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/too large/);
  });
});
