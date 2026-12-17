import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeTrap, hasMain, parseClangOutput } from "./diagnostics";
import { runWasi, type WasiRun } from "./wasi";

// fixtures/probe.wasm は fixtures/probe.c を @yowasp/clang でコンパイルしたもの（道場と同じ wasm32-wasip1）
const module = new WebAssembly.Module(readFileSync(join(__dirname, "fixtures", "probe.wasm")));
const run = (stdin: string, stdoutLimit = 64 * 1024) => runWasi(module, { stdin, stdoutLimit });
function trap(stdin: string): { error: unknown; partial: WasiRun | null } {
  let partial: WasiRun | null = null;
  try {
    runWasi(module, { stdin, stdoutLimit: 1024, onPartial: (p) => (partial = p) });
  } catch (error) {
    return { error, partial };
  }
  throw new Error("trap expected");
}

describe("runWasi", () => {
  it("標準入力を読み、標準出力を返す", () => {
    expect(run("sum 1 2\n3\n 4000000000").stdout).toBe("4000000006\n");
    expect(run("").stdout).toBe("no input\n");
    expect(run("utf8").stdout).toBe("こんにちは 100%\n");
  });

  it("exit の終了コードと標準エラーを返す", () => {
    const r = run("exit3");
    expect(r.exitCode).toBe(3);
    expect(r.stdout).toBe("before\n");
    expect(r.stderr).toBe("bad thing\n");
    expect(run("ret").exitCode).toBe(7);
    expect(run("sum 1").exitCode).toBe(0);
  });

  it("出力を上限で切る", () => {
    const r = run("big", 1000);
    expect(r.stdout.length).toBe(1000);
    expect(r.truncated).toBe(true);
    expect(run("big").truncated).toBe(true);
  });

  it("深い再帰も 8MB のスタックで動く", () => {
    expect(run("deep").stdout).toBe("10000\n");
  });

  it("時計は動き、ファイルは開けない", () => {
    expect(run("time").stdout).toBe("1\n");
    expect(run("file").stdout).toBe("null\n");
  });

  it("トラップは投げ、それまでの出力を onPartial で渡す", () => {
    const a = trap("abort");
    expect(describeTrap(a.error)).toContain("異常終了");
    expect(a.partial?.stdout).toBe("partial\n");
    expect(describeTrap(trap("div").error)).toContain("0 で割り");
    expect(describeTrap(trap("overflow").error)).toMatch(/スタック|範囲外/);
  });
});

describe("parseClangOutput", () => {
  it("clang の診断を読む", () => {
    const stderr = [
      "main.c:1:25: error: expected expression",
      "main.c:2:3: warning: unused variable 'x' [-Wunused-variable]",
      "util.h:4:1: note: previous definition is here",
      "2 errors generated.",
    ].join("\n");
    expect(parseClangOutput(stderr, 1)).toEqual([
      { kind: "ERROR", file: "main.c", line: 1, col: 25, message: "expected expression" },
      { kind: "WARNING", file: "main.c", line: 2, col: 3, message: "unused variable 'x' [-Wunused-variable]" },
      { kind: "NOTE", file: "util.h", line: 4, col: 1, message: "previous definition is here" },
    ]);
  });

  it("リンクエラーを読む", () => {
    expect(parseClangOutput("wasm-ld: error: /tmp/main-62bf3f.o: undefined symbol: bar\nclang: error: linker command failed", 1)[0]).toEqual({
      kind: "ERROR",
      file: "",
      line: 0,
      col: 0,
      message: "リンクエラー: bar が定義されていません",
    });
    expect(parseClangOutput("wasm-ld: error: /tmp/x.o: undefined symbol: main", 1)[0]?.message).toBe("リンクエラー: main 関数がありません");
  });

  it("C++ の例外には道場の事情を書き足す", () => {
    expect(parseClangOutput("main.cpp:3:5: error: cannot use 'throw' with exceptions disabled", 1)[0]?.message).toBe(
      "cannot use 'throw' with exceptions disabled（道場の C++ では例外（try・throw）を使えません）",
    );
  });

  it("読み取れない失敗は全文を誤りにする", () => {
    expect(parseClangOutput("something odd", 1)).toEqual([{ kind: "ERROR", file: "", line: 0, col: 0, message: "something odd" }]);
    expect(parseClangOutput("", 0)).toEqual([]);
  });
});

describe("hasMain", () => {
  it("コメントと文字列の中の main は数えない", () => {
    expect(hasMain("int main(void) { return 0; }")).toBe(true);
    expect(hasMain("int\nmain (int argc, char **argv) {}")).toBe(true);
    expect(hasMain("int f(void); /* main() */ // main()\nconst char *s = \"main()\";")).toBe(false);
    expect(hasMain("int domain(void) { return 1; }")).toBe(false);
  });
});
