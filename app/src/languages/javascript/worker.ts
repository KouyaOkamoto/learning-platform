// JavaScript の実行環境（Web Worker）。道場の画面が見えない iframe の中で作り、postMessage でコードを受け取る。
// - check: すべてのファイルの構文を確かめる
// - run: 入口のファイルを1回実行する（標準入力を渡し、標準出力を返す）
// 実行のたびに Worker を作り直すので（languages/worker-runtime.ts の recycle）、グローバル変数は次の実行に残らない。
// 時間切れは画面の側が Worker を止めて扱う。iframe の CSP で外への通信はできない。
import { analyze, resolveLocal, rewriteSpecifiers, type Analysis } from "./modules";
import { createNodeEnv, ExitSignal, NodeBuffer } from "./node-shim";

const OUT_LIMIT = 64 * 1024;

type FileIn = { name: string; code: string };
type Message = { type?: string; id?: number; files?: FileIn[]; entry?: string; input?: string };

const post = (m: object) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<Message>) => {
  const m = e.data ?? {};
  if (m.type === "start") {
    post({ type: "status", state: "ready", message: "準備完了（JavaScript）" });
    return;
  }
  try {
    if (m.type === "check") post({ type: "result", id: m.id, value: check(m.files ?? []) });
    else if (m.type === "run") post({ type: "result", id: m.id, value: await run(m.files ?? [], m.entry ?? "", m.input ?? "") });
  } catch (err) {
    post({ type: "result", id: m.id, error: (err as Error).message ?? String(err) });
  }
};

const isJs = (name: string) => /\.(m|c)?js$/.test(name);

function check(files: FileIn[]) {
  const out = [];
  for (const f of files) {
    if (!isJs(f.name)) continue;
    const a = analyze(f.name, f.code);
    if ("message" in a) out.push({ kind: "ERROR", file: f.name, line: a.line, col: a.col, message: a.message });
  }
  return out;
}

async function run(files: FileIn[], entry: string, input: string) {
  const names = files.map((f) => f.name);
  const entryName = names.find((n) => n.replace(/\.(m|c)?js$/, "") === entry && isJs(n));
  if (!entryName) throw new Error(`実行の入口 ${entry} が見つかりません`);

  // 出力（上限で切る）
  let stdout = "";
  let truncated = false;
  const write = (s: string) => {
    const room = OUT_LIMIT - stdout.length;
    if (s.length > room) truncated = true;
    if (room > 0) stdout += s.slice(0, room);
  };

  // タイマーを数え、すべて終わるまで待つ（Node.js がイベントループの終わりまで動くのと同じ）
  const real = { setTimeout: self.setTimeout.bind(self), clearTimeout: self.clearTimeout.bind(self) };
  const pending = new Set<number>();
  let failure: unknown = null;
  let finished = false;
  const guard = (fn: () => void) => () => {
    // 例外や process.exit のあとは、残りのタイマーを動かさない（Node.js ではそこでプロセスが終わる）
    if (finished || failure !== null) return;
    try {
      fn();
    } catch (err) {
      failure ??= err;
    }
  };
  const later = (fn: () => void) => {
    const id = real.setTimeout(() => {
      pending.delete(id);
      guard(fn)();
    }, 0);
    pending.add(id);
  };

  const env = createNodeEnv({ stdin: input, write, later, fileName: entryName });
  const g = self as unknown as Record<string, unknown>;
  g.process = env.process;
  g.console = env.console;
  g.Buffer = NodeBuffer;
  g.global = self;
  g.setTimeout = (fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = real.setTimeout(() => {
      pending.delete(id);
      guard(() => fn(...args))();
    }, ms);
    pending.add(id);
    return id;
  };
  g.clearTimeout = (id: number) => {
    pending.delete(id);
    real.clearTimeout(id);
  };
  g.setImmediate = (fn: (...a: unknown[]) => void, ...args: unknown[]) => (g.setTimeout as (...a: unknown[]) => number)(fn, 0, ...args);
  g.clearImmediate = g.clearTimeout;
  const intervals = new Set<number>();
  g.setInterval = (fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = self.setInterval(guard(() => fn(...args)), ms);
    intervals.add(id);
    return id;
  };
  g.clearInterval = (id: number) => {
    intervals.delete(id);
    self.clearInterval(id);
  };
  self.addEventListener("unhandledrejection", (ev) => {
    ev.preventDefault();
    failure ??= ev.reason;
  });

  // モジュールを用意する
  const analyses = new Map<string, Analysis>();
  for (const f of files) {
    if (!isJs(f.name)) continue;
    const a = analyze(f.name, f.code);
    if ("message" in a) throw new Error(`${f.name}:${a.line}:${a.col} ${a.message}`);
    analyses.set(f.name, a);
  }
  const code = new Map(files.map((f) => [f.name, f.code]));
  const blobNames = new Map<string, string>(); // blob URL → ファイル名（エラーの行き先を読みやすくする）
  const esmUrls = new Map<string, string>();
  const cjsCache = new Map<string, { exports: unknown }>();
  (self as unknown as { __dojo: unknown }).__dojo = { builtins: env.builtins, require: (n: string) => requireFile(n) };

  const builtinModule = (spec: string) => {
    const mod = env.builtins[spec] as Record<string, unknown>;
    const keys = Object.keys(mod).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== "default");
    const src = `const m = globalThis.__dojo.builtins[${JSON.stringify(spec)}];\nexport default m;\n${keys
      .map((k) => `export const ${k} = m[${JSON.stringify(k)}];`)
      .join("\n")}\n`;
    return URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  };
  const cjsModule = (name: string) =>
    URL.createObjectURL(new Blob([`export default globalThis.__dojo.require(${JSON.stringify(name)});\n`], { type: "text/javascript" }));

  const visiting = new Set<string>();
  const esmUrl = (name: string): string => {
    const done = esmUrls.get(name);
    if (done) return done;
    if (visiting.has(name)) throw new Error(`${name} の import が循環しています（ブラウザの道場では循環する import を使えません）`);
    visiting.add(name);
    const a = analyses.get(name)!;
    const src = rewriteSpecifiers(code.get(name) ?? "", a.specifiers, (spec) => {
      if (env.builtins[spec]) return builtinModule(spec);
      const local = resolveLocal(spec, names);
      if (!local) throw new Error(`${name}: モジュール "${spec}" はブラウザの道場では使えません`);
      return analyses.get(local)?.kind === "esm" ? esmUrl(local) : cjsModule(local);
    });
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    blobNames.set(url, name);
    esmUrls.set(name, url);
    visiting.delete(name);
    return url;
  };

  function requireFile(name: string): unknown {
    const cached = cjsCache.get(name);
    if (cached) return cached.exports;
    if (analyses.get(name)?.kind === "esm") throw new Error(`${name} は ES モジュールなので require できません。import を使ってください`);
    const module = { exports: {} as unknown };
    cjsCache.set(name, module);
    const req = (spec: string) => {
      if (env.builtins[spec]) return env.builtins[spec];
      const local = resolveLocal(spec, names);
      if (!local) throw new Error(`モジュール "${spec}" はブラウザの道場では使えません`);
      return requireFile(local);
    };
    // 包む関数の頭は1行目に置く（エラーの行番号は describe で1行ずらして直す）
    const wrapper = (0, eval)(
      `(function (exports, require, module, __filename, __dirname) {\n${code.get(name) ?? ""}\n})\n//# sourceURL=${name}`,
    ) as (...a: unknown[]) => void;
    wrapper.call(module.exports, module.exports, req, module, `/${name}`, "/");
    return module.exports;
  }

  // 実行する
  const started = performance.now();
  let status: "ok" | "exception" = "ok";
  let error = "";
  try {
    if (analyses.get(entryName)?.kind === "esm") await import(/* @vite-ignore */ esmUrl(entryName));
    else requireFile(entryName);
    // タイマーや標準入力のイベントが残っていれば、終わるまで待つ
    while (failure === null && (pending.size > 0 || intervals.size > 0)) await new Promise((r) => real.setTimeout(r, 0));
    await new Promise((r) => real.setTimeout(r, 0));
    if (failure !== null) throw failure;
  } catch (err) {
    if (err instanceof ExitSignal) {
      if (err.code !== 0) {
        status = "exception";
        error = `process.exit(${err.code}) で終了しました`;
      }
    } else {
      status = "exception";
      error = describe(err, blobNames, names, new Set([...analyses].filter(([, a]) => a.kind === "cjs").map(([n]) => n)));
    }
  } finally {
    finished = true;
  }
  return { status, error, stdout, truncated, runMs: Math.round(performance.now() - started) };
}

/** 例外を、Node.js のように「名前: メッセージ」とユーザのファイルの行だけの形にする。 */
function describe(err: unknown, blobNames: Map<string, string>, names: string[], cjs: Set<string>): string {
  if (!(err instanceof Error)) return `Uncaught ${typeof err === "string" ? err : JSON.stringify(err) ?? String(err)}`;
  const head = `${err.name}: ${err.message}`;
  const lines = (err.stack ?? "").split("\n").slice(1);
  const frames = lines
    .map((l) => {
      let s = l;
      for (const [url, name] of blobNames) s = s.split(url).join(name);
      // CommonJS のファイルは関数で包んだ1行の分だけ行番号がずれている
      for (const name of cjs) s = s.replace(new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)`, "g"), (_, l: string) => `${name}:${Number(l) - 1}`);
      return s.replace(/\bat Object\.eval\b/, "at Object.<anonymous>");
    })
    .filter((l) => names.some((n) => l.includes(`${n}:`)));
  return [head, ...frames].join("\n");
}
