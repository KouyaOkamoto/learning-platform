// Python の実行環境（Pyodide）。メイン画面が Web Worker として開き、postMessage でコードを受け取って実行する。
// 時間切れはメイン画面がこの Worker を止める（terminate）ことで扱うので、ここでは時間を見ない。
// Worker の中では localStorage（トークンの置き場所）は使えない。
// モジュールの Worker として開く（Pyodide は pyodide.mjs を import で読み込む）。

const PYODIDE_VERSION = "314.0.8";
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

// 実行の助けになる Python のコード。ファイルを置いて構文を確かめ、標準入力を渡して入口のファイルを __main__ として動かす。
const HELPER = String.raw`
import io, os, sys, runpy, shutil, traceback, time

_OUT_LIMIT = 64 * 1024

class _Capture(io.TextIOBase):
    def __init__(self):
        self.parts = []
        self.size = 0
        self.truncated = False
    def writable(self):
        return True
    def write(self, s):
        room = _OUT_LIMIT - self.size
        if room <= 0:
            if s:
                self.truncated = True
            return len(s)
        if len(s) > room:
            self.truncated = True
        piece = s[:room]
        self.parts.append(piece)
        self.size += len(piece)
        return len(s)
    def getvalue(self):
        return "".join(self.parts)

def _dojo_place(workdir, files):
    os.makedirs(workdir, exist_ok=True)
    for name, code in files:
        with open(os.path.join(workdir, name), "w", encoding="utf-8") as f:
            f.write(code)

def _dojo_check(files):
    out = []
    for name, code in files:
        if not name.endswith(".py"):
            continue
        try:
            compile(code, name, "exec")
        except SyntaxError as e:
            out.append({"kind": "ERROR", "file": name, "line": e.lineno or 0, "col": e.offset or 0, "message": e.msg})
    return out

def _dojo_forget():
    # 前の実行で読み込んだユーザのモジュールを忘れる（同じ名前のファイルを直して実行し直すため）
    for k, m in list(sys.modules.items()):
        f = getattr(m, "__file__", None) or ""
        if f.startswith("/tmp/dojo/"):
            del sys.modules[k]

def _dojo_format(e, workdir):
    tb = e.__traceback__
    # 実行の仕組み（runpy など）の行は除き、ユーザのファイルからの行だけを出す
    while tb is not None and not tb.tb_frame.f_code.co_filename.startswith(workdir):
        tb = tb.tb_next
    text = "".join(traceback.format_exception(type(e), e, tb))
    return text.replace(workdir + "/", "")

def _dojo_run(workdir, entry, stdin):
    _dojo_forget()
    cap = _Capture()
    old = sys.stdin, sys.stdout, sys.stderr, list(sys.path), os.getcwd()
    sys.stdin, sys.stdout = io.StringIO(stdin), cap
    sys.stderr = io.StringIO()
    sys.path.insert(0, workdir)
    os.chdir(workdir)
    status, error = "ok", ""
    start = time.perf_counter()
    try:
        runpy.run_path(os.path.join(workdir, entry + ".py"), run_name="__main__")
    except SystemExit as e:
        if e.code not in (None, 0):
            status, error = "exception", "SystemExit: " + str(e.code)
    except BaseException as e:
        status, error = "exception", _dojo_format(e, workdir)
    finally:
        ms = int((time.perf_counter() - start) * 1000)
        sys.stdin, sys.stdout, sys.stderr = old[0], old[1], old[2]
        sys.path[:] = old[3]
        os.chdir(old[4])
        shutil.rmtree(workdir, ignore_errors=True)
    return {"status": status, "error": error, "stdout": cap.getvalue(), "truncated": cap.truncated, "runMs": ms}
`;

let pyodide = null;
let loading = null;
let workId = 0;

function post(m) {
  self.postMessage(m);
}

function load() {
  if (!loading) {
    loading = (async () => {
      const t0 = performance.now();
      post({ type: "status", state: "loading", message: "Python の実行環境を読み込んでいます…（初回は数秒かかります）" });
      const { loadPyodide } = await import(PYODIDE_URL + "pyodide.mjs");
      pyodide = await loadPyodide({ indexURL: PYODIDE_URL });
      pyodide.runPython(HELPER);
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      post({ type: "status", state: "ready", message: `準備完了（Python ${pyodide.runPython("import sys; sys.version.split()[0]")}・${sec} 秒）` });
    })();
    loading.catch((err) => {
      post({ type: "status", state: "error", message: String(err && err.message ? err.message : err) });
    });
  }
  return loading;
}

const toJs = (proxy) => {
  const v = proxy.toJs({ dict_converter: Object.fromEntries });
  proxy.destroy();
  return v;
};

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === "start") {
    load().catch(() => {});
    return;
  }
  if (m.type !== "check" && m.type !== "run") return;
  try {
    await load();
    const files = m.files.map((f) => [f.name, f.code]);
    if (m.type === "check") {
      const diagnostics = toJs(pyodide.globals.get("_dojo_check")(pyodide.toPy(files)));
      post({ type: "result", id: m.id, value: diagnostics });
      return;
    }
    const workdir = `/tmp/dojo/${++workId}`;
    pyodide.globals.get("_dojo_place")(workdir, pyodide.toPy(files));
    const run = toJs(pyodide.globals.get("_dojo_run")(workdir, m.entry, m.input));
    post({ type: "result", id: m.id, value: run });
  } catch (err) {
    post({ type: "result", id: m.id, error: String(err && err.message ? err.message : err) });
  }
};

post({ type: "hello" });
