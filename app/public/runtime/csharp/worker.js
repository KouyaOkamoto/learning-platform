// C# の実行環境（ブラウザの .NET と C# コンパイラ Roslyn。app/runtimes/csharp/ をビルドした _framework/ を読む）。
// 道場の画面が見えない iframe（index.html）の中で、モジュールの Worker として開く。
// - check: コンパイルし、診断と、できたアセンブリ（artifact）を返す
// - run:   artifact を、標準入力を渡して1回動かす
// 時間切れは画面の側が Worker を止めて扱う。作り直した Worker（start の respawn）はコンパイラの準備運動を省く。

// .NET は、読み込まれたときに onmessage がある Worker を自分のスレッド用の Worker と見なして待ち続けるので、
// 単独の Worker（sidecar）だと先に知らせる
globalThis.dotnetSidecar = true;

const post = (m) => self.postMessage(m);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let ready = null;
/** 実行中に .NET が標準エラーへスタックオーバーフローを報告したか（止まった理由を見分けるのに使う） */
let stackOverflow = false;

/**
 * コンパイルする。ブラウザの .NET は1本のスレッドで動き、Roslyn が PDB（行番号の情報）を書くときに Task.Run の結果を
 * 待とうとすると、起動直後だけ「Cannot wait on monitors」で失敗する（一度ブラウザに処理を返すと、以後は通る）。
 * そのときは処理を返してからやり直す。
 */
async function compileWithRetry(dojo, filesJson) {
  for (let attempt = 0; ; attempt++) {
    try {
      return dojo.Compile(filesJson);
    } catch (err) {
      if (attempt >= 3 || !/Cannot wait on monitors/.test(String(err?.message ?? err))) throw err;
      await tick();
    }
  }
}

/**
 * .NET の部品（WebAssembly とアセンブリ）を、ビルドが作った gzip（.gz）から読む。GitHub Pages は .wasm を圧縮して
 * 送らないことがあるので、自分で展開する（約 39MB が約 15MB の転送になる）。サーバーが展開済みで返したときはそのまま使う。
 */
async function loadGzipped(url) {
  const res = await fetch(`${url}.gz`);
  if (!res.ok) throw new Error(`${url}.gz を読み込めませんでした（${res.status}）`);
  let bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const type = url.endsWith(".wasm") && url.includes("dotnet.native") ? "application/wasm" : "application/octet-stream";
  return new Response(bytes, { headers: { "content-type": type } });
}

/** .NET を起動し、C# の関数を受け取る（一度だけ）。 */
function start(warmup) {
  ready ??= (async () => {
    post({ type: "status", state: "loading", message: "C# の実行環境を読み込み中…" });
    let dotnet;
    try {
      ({ dotnet } = await import("./_framework/dotnet.js"));
    } catch {
      throw new Error("C# の実行環境（_framework/）が見つかりません。開発中なら npm run build:csharp -w app でビルドしてください");
    }
    let last = -1;
    const api = await dotnet
      // 読み込んだファイルを Cache Storage に置く機能は Worker では動かない（document を使う）ので切る。ブラウザの HTTP キャッシュは効く
      .withConfig({ cacheBootResources: false })
      // JavaScript のファイル（dotnet.*.js）はふつうに読む（GitHub Pages が圧縮して送る）
      .withResourceLoader((type, _name, defaultUri) => (type === "dotnetwasm" || type === "assembly" || type === "pdb" ? loadGzipped(defaultUri) : undefined))
      .withModuleConfig({
        // .NET 自身の標準エラーはコンソールに出さない（スタックオーバーフローでは何千行も出る）
        printErr: (line) => {
          if (String(line).includes("StackOverflowException")) stackOverflow = true;
        },
        onDownloadResourceProgress: (loaded, total) => {
          const pct = total ? Math.floor((loaded / total) * 100) : 0;
          if (pct !== last) {
            last = pct;
            post({ type: "status", state: "loading", message: `C# の実行環境を読み込み中… ${pct}%` });
          }
        },
      })
      .create();
    const exports = await api.getAssemblyExports(api.getConfig().mainAssemblyName);
    const dojo = exports.Dojo;
    if (warmup) {
      // 1回目のコンパイルは遅いので、小さなプログラムで先に済ませておく
      post({ type: "status", state: "loading", message: "C# コンパイラを準備中…" });
      await compileWithRetry(dojo, JSON.stringify({ "Warmup.cs": "class Warmup { static void Main() { System.Console.WriteLine(1); } }" }));
    }
    post({ type: "status", state: "ready", message: "準備完了（C# / .NET）" });
    return dojo;
  })();
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

self.onmessage = async (e) => {
  const m = e.data ?? {};
  if (m.type === "start") {
    start(!m.respawn).catch((err) =>
      post({ type: "status", state: "error", message: String(err?.message ?? err) }),
    );
    return;
  }
  try {
    if (m.type === "check") post({ type: "result", id: m.id, value: await compile(m.files ?? []) });
    else if (m.type === "run") {
      const r = await run(m.artifact, m.input ?? "");
      post({ type: "result", id: m.id, value: r.value, fatal: r.fatal });
    }
  } catch (err) {
    post({ type: "result", id: m.id, error: String(err?.message ?? err) });
  }
};

async function compile(files) {
  const dojo = await start(true);
  const sources = files.filter((f) => f.name.endsWith(".cs"));
  if (sources.length === 0) {
    return { diagnostics: [{ kind: "ERROR", file: "", line: 0, col: 0, message: "C# のソースファイルがありません" }], artifact: null };
  }
  const r = JSON.parse(await compileWithRetry(dojo, JSON.stringify(Object.fromEntries(files.map((f) => [f.name, f.code])))));
  return { diagnostics: r.diagnostics, artifact: r.assembly ? { assembly: r.assembly, pdb: r.pdb } : null };
}

async function run(artifact, input) {
  if (!artifact) throw new Error("コンパイルしたプログラムがありません");
  const dojo = await start(false);
  const started = performance.now();
  stackOverflow = false;
  try {
    const r = JSON.parse(await dojo.Run(artifact.assembly, artifact.pdb, input));
    return { value: { ...r, runMs: Math.round(performance.now() - started) }, fatal: false };
  } catch (err) {
    // .NET 自体が止まった（深すぎる再帰でスタックが尽きた、Environment.Exit を呼んだ、など）。
    // この Worker はもう使えないので、画面の側に作り直してもらう（fatal）
    const msg = String(err?.message ?? err);
    const error = stackOverflow
      ? "実行時エラー: 再帰が深すぎてスタックが足りません（System.StackOverflowException）"
      : /terminated with exit/i.test(msg)
        ? "実行時エラー: プログラムが実行環境ごと終了しました（道場では Environment.Exit は使えません）"
        : `実行時エラー: 実行環境が止まりました（${msg.slice(0, 300)}）`;
    return { value: { status: "exception", error, stdout: "", truncated: false, runMs: Math.round(performance.now() - started) }, fatal: true };
  }
}
