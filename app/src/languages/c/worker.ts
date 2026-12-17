// C・C++ の実行環境（Web Worker）。道場の画面が見えない iframe の中で作り、postMessage でコードを受け取る。
// - check: clang（WebAssembly にした LLVM。@yowasp/clang を cdn.jsdelivr.net から読む）でコンパイルし、
//          診断と、できたプログラム（wasm32-wasip1 の WebAssembly）を返す
// - run:   check が返したプログラムを、標準入力を渡して1回動かす（./wasi.ts）
// 言語は Worker の URL の ?lang=c / ?lang=cpp で決める。
// 時間切れは画面の側が Worker を止めて扱う。作り直した Worker（start の respawn）はコンパイラを読み込まずにすぐ
// 準備完了を返す（プログラムは画面の側が持っていて run で渡すので、残りのテストケースはコンパイラなしで動く）。
import { describeTrap, hasMain, parseClangOutput } from "./diagnostics";
import { runWasi, type WasiRun } from "./wasi";

/** 使う @yowasp/clang の版（LLVM 22）。変えるときは C・C++ の採点を確かめ直す */
const CLANG_URL = "https://cdn.jsdelivr.net/npm/@yowasp/clang@22.0.0-git20695-13/gen/bundle.js";
const OUT_LIMIT = 64 * 1024;
/** スタックの大きさ（既定の 64KB では深い再帰ですぐ足りなくなる） */
const STACK_SIZE = 8 * 1024 * 1024;

type FileIn = { name: string; code: string };
type Message = { type?: string; id?: number; respawn?: boolean; files?: FileIn[]; input?: string; artifact?: Uint8Array };
type Tree = { [name: string]: Tree | string | Uint8Array };
type ClangCommand = (
  args: string[],
  files: Tree,
  options: { stdout?: (b: Uint8Array | null) => void; stderr?: (b: Uint8Array | null) => void; fetchProgress?: (e: { totalLength: number; doneLength: number }) => void },
) => Promise<Tree>;

const LANG = new URL(self.location.href).searchParams.get("lang") === "cpp" ? "cpp" : "c";
const LABEL = LANG === "cpp" ? "C++" : "C";
const SOURCE = LANG === "cpp" ? /\.cpp$/ : /\.c$/;
// C++ は例外なし（同梱の C++ ライブラリが例外に対応していないため。try・throw はコンパイルエラーになり、
// 標準ライブラリの中で起きる例外は、メッセージを出して異常終了する）
const FLAGS =
  LANG === "cpp"
    ? ["clang++", "-std=c++17", "-O2", "-fno-exceptions", "-isystem", "dojo-include"]
    : ["clang", "-std=c17", "-O2"];
/** g++ にある <bits/stdc++.h> の代わり（よく使う標準ヘッダをまとめて読む）。C++ のときだけ置く */
const STDCPP_HEADERS =
  "algorithm array bitset cassert cctype cfloat climits cmath complex cstdint cstdio cstdlib cstring ctime deque functional iomanip iostream istream iterator limits list map memory numeric optional ostream queue random set sstream stack string string_view tuple type_traits unordered_map unordered_set utility variant vector";
const EXTRA_FILES: Tree =
  LANG === "cpp"
    ? { "dojo-include": { bits: { "stdc++.h": STDCPP_HEADERS.split(" ").map((h) => `#include <${h}>`).join("\n") + "\n" } } }
    : {};

const post = (m: object) => (self as unknown as Worker).postMessage(m);

let clang: Promise<ClangCommand> | null = null;

/** コンパイラを読み込む（一度だけ）。初回は 20MB ほどをダウンロードする（2回目からはブラウザのキャッシュ） */
function loadClang(): Promise<ClangCommand> {
  clang ??= (async () => {
    post({ type: "status", state: "loading", message: `${LABEL} コンパイラを読み込み中…` });
    const mod = (await import(/* @vite-ignore */ CLANG_URL)) as { runClang: ClangCommand };
    // 本体（WebAssembly とヘッダ類）は初めて動かすときに読み込まれる。--version で先に済ませておく
    // （--version なら進み具合の知らせ fetchProgress が届く。ふつうのコンパイルでは届かない）
    let last = -1;
    await mod.runClang(["clang", "--version"], {}, {
      stdout: () => {},
      fetchProgress: ({ totalLength, doneLength }) => {
        const pct = totalLength ? Math.floor((doneLength / totalLength) * 100) : 0;
        if (pct !== last) {
          last = pct;
          post({ type: "status", state: "loading", message: `${LABEL} コンパイラを読み込み中… ${pct}%` });
        }
      },
    });
    post({ type: "status", state: "ready", message: `準備完了（${LABEL} / clang）` });
    return mod.runClang;
  })();
  clang.catch(() => {
    clang = null;
  });
  return clang;
}

self.onmessage = async (e: MessageEvent<Message>) => {
  const m = e.data ?? {};
  if (m.type === "start") {
    if (m.respawn) {
      post({ type: "status", state: "ready", message: `準備完了（${LABEL} / clang）` });
      return;
    }
    loadClang().catch((err: Error) =>
      post({ type: "status", state: "error", message: `${LABEL} コンパイラを読み込めませんでした: ${err.message}` }),
    );
    return;
  }
  try {
    if (m.type === "check") post({ type: "result", id: m.id, value: await compile(m.files ?? []) });
    else if (m.type === "run") post({ type: "result", id: m.id, value: await run(m.artifact, m.input ?? "") });
  } catch (err) {
    post({ type: "result", id: m.id, error: (err as Error).message ?? String(err) });
  }
};

async function compile(files: FileIn[]) {
  const runClang = await loadClang();
  const sources = files.filter((f) => SOURCE.test(f.name)).map((f) => f.name);
  if (sources.length === 0) {
    return { diagnostics: [{ kind: "ERROR", file: "", line: 0, col: 0, message: `${LABEL} のソースファイルがありません` }], artifact: null };
  }
  // main がないとリンクは通ってしまい、実行するとトラップで止まる。先に分かりやすく知らせる
  if (!files.some((f) => SOURCE.test(f.name) && hasMain(f.code))) {
    return { diagnostics: [{ kind: "ERROR", file: "", line: 0, col: 0, message: "main 関数がありません" }], artifact: null };
  }
  const tree: Tree = { ...EXTRA_FILES, ...Object.fromEntries(files.map((f) => [f.name, f.code])) };
  const chunks: Uint8Array[] = [];
  const collect = (b: Uint8Array | null) => {
    if (b) chunks.push(b.slice());
  };
  let exitCode = 0;
  let output: Tree = {};
  try {
    output = await runClang(
      [...FLAGS, "-fno-color-diagnostics", "-fno-caret-diagnostics", `-Wl,-z,stack-size=${STACK_SIZE}`, ...sources, "-o", "main.wasm", "-lm"],
      tree,
      { stdout: collect, stderr: collect },
    );
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code !== "number") throw err;
    exitCode = code;
  }
  const stderr = new TextDecoder().decode(concat(chunks));
  const diagnostics = parseClangOutput(stderr, exitCode);
  const wasm = output["main.wasm"];
  return { diagnostics, artifact: exitCode === 0 && wasm instanceof Uint8Array ? wasm : null };
}

async function run(artifact: Uint8Array | undefined, input: string) {
  if (!artifact) throw new Error("コンパイルしたプログラムがありません");
  const started = performance.now();
  const module = await WebAssembly.compile(artifact as Uint8Array<ArrayBuffer>);
  let partial: WasiRun | null = null;
  const ms = () => Math.round(performance.now() - started);
  try {
    const r = runWasi(module, { stdin: input, stdoutLimit: OUT_LIMIT, onPartial: (p) => (partial = p) });
    if (r.exitCode !== 0) {
      return {
        status: "exception",
        error: withStderr(`終了コード ${r.exitCode} で終わりました（main が 0 以外を返したか、exit が呼ばれました）`, r.stderr),
        stdout: r.stdout,
        truncated: r.truncated,
        runMs: ms(),
      };
    }
    return { status: "ok", error: "", stdout: r.stdout, truncated: r.truncated, runMs: ms() };
  } catch (err) {
    const p = partial as WasiRun | null;
    return { status: "exception", error: withStderr(describeTrap(err), p?.stderr ?? ""), stdout: p?.stdout ?? "", truncated: p?.truncated ?? false, runMs: ms() };
  }
}

function withStderr(message: string, stderr: string): string {
  const tail = stderr.trim();
  return tail ? `${message}\n${tail.slice(-2000)}` : message;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}
