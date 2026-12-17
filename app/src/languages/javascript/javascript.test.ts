import { format as nodeFormat } from "node:util";
import { describe, expect, it } from "vitest";
import { analyze, resolveLocal, rewriteSpecifiers } from "./modules";
import { createNodeEnv, format, NodeBuffer } from "./node-shim";

describe("ファイルの読み解き", () => {
  it("require を使う .js は CommonJS、import / export を使う .js は ES モジュール", () => {
    expect(analyze("main.js", 'const fs = require("fs");\nconsole.log(1);')).toMatchObject({ kind: "cjs" });
    expect(analyze("main.js", "return;")).toMatchObject({ kind: "cjs" });
    const esm = analyze("solution.js", 'import { a } from "./util.js";\nexport function f() { return import("./b.js"); }\nexport * from "./c";');
    expect(esm).toMatchObject({ kind: "esm" });
    if ("kind" in esm) expect(esm.specifiers.map((s) => s.value)).toEqual(["./util.js", "./b.js", "./c"]);
    expect(analyze("x.mjs", "const a = 1;")).toMatchObject({ kind: "esm" });
  });

  it("構文の誤りは行・列を返す", () => {
    expect(analyze("main.js", "const a = ;\n")).toEqual({ line: 1, col: 11, message: "Unexpected token" });
    expect(analyze("main.js", "function f() {\n  return 1\n")).toMatchObject({ line: 3 });
  });

  it("import の行き先を書き換え、ファイル名に直す", () => {
    const code = 'import a from "./util";\nimport fs from "fs";';
    const r = analyze("m.js", code);
    if (!("kind" in r)) throw new Error("parse");
    expect(rewriteSpecifiers(code, r.specifiers, (s) => (s === "fs" ? null : "blob:x"))).toBe('import a from "blob:x";\nimport fs from "fs";');
    expect(resolveLocal("./util", ["util.js"])).toBe("util.js");
    expect(resolveLocal("./util.js", ["util.js"])).toBe("util.js");
    expect(resolveLocal("lodash", ["util.js"])).toBeNull();
  });
});

describe("console.log の表示", () => {
  // Node.js の util.format と同じ文字列になるもの
  const same: unknown[][] = [
    ["a", 1, true, null, undefined],
    [[1, 2, 3]],
    [["a", "b"]],
    [{ a: 1, "b-c": "x" }],
    [{ a: [1, { b: 2 }] }],
    [[]],
    [{}],
    [new Map([["a", 1]])],
    [new Set([1, 2])],
    ["%s は %d 個", "りんご", 3],
    ["%j", { a: [1] }],
    ["100%%"],
    [-0],
    [10n],
    [[1.5, -2]],
    [{ nested: { deep: { deeper: { deepest: 1 } } } }],
  ];
  for (const args of same) {
    it(nodeFormat("%j", args.map(String)), () => {
      expect(format(...args)).toBe(nodeFormat(...(args as [unknown, ...unknown[]])));
    });
  }
});

describe("Buffer", () => {
  it("文字列・base64・hex を行き来する", () => {
    expect(NodeBuffer.from("あa", "utf8").toString("base64")).toBe(Buffer.from("あa", "utf8").toString("base64"));
    expect(NodeBuffer.from("44GCYQ==", "base64").toString()).toBe("あa");
    expect(NodeBuffer.from("hi").toString("hex")).toBe("6869");
  });
});

describe("標準入力", () => {
  const env = (stdin: string) => {
    let out = "";
    const queue: Array<() => void> = [];
    const e = createNodeEnv({ stdin, write: (s) => (out += s), later: (fn) => queue.push(fn), fileName: "main.js" });
    const flush = () => {
      while (queue.length) queue.shift()!();
    };
    return { e, flush, out: () => out };
  };

  it("fs.readFileSync(0) は標準入力全体", () => {
    const { e } = env("1 2\n3\n");
    const fs = e.builtins.fs as { readFileSync: (p: unknown, o?: unknown) => unknown };
    expect(fs.readFileSync(0, "utf8")).toBe("1 2\n3\n");
    expect(String(fs.readFileSync("/dev/stdin"))).toBe("1 2\n3\n");
    expect(() => fs.readFileSync("input.txt", "utf8")).toThrow(/ENOENT/);
  });

  it("readline は1行ずつ line を出し、最後に close", () => {
    const { e, flush } = env("a\r\nb\n");
    const rl = (e.builtins.readline as { createInterface: (o: unknown) => { on: (n: string, f: (x?: string) => void) => unknown } }).createInterface({});
    const got: string[] = [];
    rl.on("line", (l) => got.push(l!));
    rl.on("close", () => got.push("<close>"));
    flush();
    expect(got).toEqual(["a", "b", "<close>"]);
  });

  it("process.stdin の data と end", () => {
    const { e, flush } = env("x\n");
    const stdin = e.process.stdin as { setEncoding: (s: string) => unknown; on: (n: string, f: (x?: unknown) => void) => unknown };
    const got: unknown[] = [];
    stdin.setEncoding("utf8");
    stdin.on("data", (d) => got.push(d));
    stdin.on("end", () => got.push("<end>"));
    flush();
    expect(got).toEqual(["x\n", "<end>"]);
  });

  it("console.log は標準出力に書き、console.error は捨てる", () => {
    const { e, out } = env("");
    const c = e.console as { log: (...a: unknown[]) => void; error: (...a: unknown[]) => void };
    c.log("a", [1]);
    c.error("x");
    expect(out()).toBe("a [ 1 ]\n");
  });
});
