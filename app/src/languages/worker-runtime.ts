// Web Worker で動く実行環境（Python・JavaScript・C・C++・C#）との橋渡し。
// Worker は持ち主のページの CSP を引き継ぐので、見えない iframe（public/runtime/<言語>/index.html。言語の実行環境に
// 要るものだけを許す CSP を持つ）の中で作る。道場の画面の CSP は変えない。
// Worker は「構文の確認・コンパイル（check）」と「1回の実行（run）」だけを受け持ち、時間はこちらで計る。
// check は診断の配列か、{ diagnostics, artifact }（コンパイルしたプログラム）を返す。artifact は run に渡す。
// run の結果に fatal: true が付いていたら、実行環境ごと止まったので、その Worker は捨てて作り直す。
// 制限時間を過ぎたら Worker を止めて（terminate）作り直す。無限ループでも画面は止まらない。
import type { CompileDiagnostic, ExecutionRequest, ExecutionResult, ProgramRun, Runtime, RuntimeStatus } from "./runtime";

/** 時間切れになったら作り直すので、1回の採点で何度も時間切れになると遅くなる。これを超えたら残りは実行しない */
const MAX_TIMEOUTS = 3;
/** Worker とのやりとりにかかる時間の分だけ、制限時間に足す猶予 */
const GRACE_MS = 300;

type CheckResult = CompileDiagnostic[] | { diagnostics: CompileDiagnostic[]; artifact?: unknown };
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
const TIMEOUT = Symbol("timeout");

export class WorkerRuntime implements Runtime {
  #status: RuntimeStatus = { state: "idle", message: "" };
  #listeners = new Set<(s: RuntimeStatus) => void>();
  #worker: Worker | null = null;
  #ready: Promise<void> | null = null;
  #pending = new Map<number, Pending>();
  #nextId = 1;
  #queue: Promise<unknown> = Promise.resolve();

  #frame: Promise<Window> | null = null;

  /**
   * framePath: Worker の持ち主になる iframe のページ（public/ からの場所）。
   * workerUrl: Worker のスクリプト（public/ からの場所、または絶対 URL）。モジュールの Worker として開く。
   * recycle: 実行のたびに Worker を作り直す（グローバル変数を次の実行に残さない。起動の速い言語向け）。
   */
  constructor(
    private readonly framePath: string,
    private readonly workerUrl: string,
    private readonly label: string,
    private readonly options: { recycle?: boolean } = {},
  ) {}

  /** Worker の持ち主になる iframe を開く（一度だけ）。 */
  #frameWindow(): Promise<Window> {
    this.#frame ??= new Promise<Window>((resolve, reject) => {
      const frame = document.createElement("iframe");
      frame.src = new URL(this.framePath, document.baseURI).href;
      frame.title = `${this.label} の実行環境`;
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.className = "runtime-frame";
      frame.addEventListener("load", () => resolve(frame.contentWindow!));
      frame.addEventListener("error", () => reject(new Error(`${this.label} の実行環境を開けませんでした`)));
      document.body.append(frame);
    });
    this.#frame.catch(() => {
      this.#frame = null;
    });
    return this.#frame;
  }

  status() {
    return this.#status;
  }

  subscribe(fn: (s: RuntimeStatus) => void) {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  #set(s: RuntimeStatus) {
    this.#status = s;
    for (const fn of this.#listeners) fn(s);
  }

  /** Worker を作り、読み込みが終わるまで待つ。quiet: 作り直しを画面に出さない（recycle のとき） */
  #spawn(quiet = false, respawn = false): Promise<void> {
    if (this.#ready) return this.#ready;
    if (!quiet) this.#set({ state: "loading", message: `${this.label} の実行環境を準備中…` });
    this.#ready = this.#frameWindow().then((win) => this.#startWorker(win, respawn));
    this.#ready.catch((err: Error) => {
      this.#kill();
      this.#set({ state: "error", message: err.message });
    });
    return this.#ready;
  }

  /** respawn: 時間切れのあとの作り直し（コンパイラなど、実行に要らない重いものは読み込まなくてよい） */
  #startWorker(win: Window, respawn: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const WorkerInFrame = (win as unknown as { Worker: typeof Worker }).Worker;
      const worker = new WorkerInFrame(new URL(this.workerUrl, document.baseURI).href, { type: "module" });
      this.#worker = worker;
      worker.onmessage = (e: MessageEvent) => {
        const m = e.data as {
          type?: string;
          state?: RuntimeStatus["state"];
          message?: string;
          id?: number;
          value?: unknown;
          error?: string;
          fatal?: boolean;
        };
        if (m?.type === "status" && m.state) {
          this.#set({ state: m.state, message: m.message ?? "" });
          if (m.state === "ready") resolve();
          if (m.state === "error") reject(new Error(m.message ?? `${this.label} の実行環境を読み込めませんでした`));
        } else if (m?.type === "result" && typeof m.id === "number") {
          const p = this.#pending.get(m.id);
          if (!p) return;
          this.#pending.delete(m.id);
          if (m.error !== undefined) p.reject(new Error(m.error));
          else p.resolve(m.value);
          if (m.fatal && this.#worker === worker) {
            this.#kill();
            this.#set({ state: "loading", message: `${this.label} の実行環境を作り直しています…` });
          }
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        reject(new Error(e.message || `${this.label} の実行環境を開けませんでした`));
      };
      worker.postMessage({ type: "start", respawn });
    });
  }

  /** Worker を止める。待っている依頼は失敗にする。 */
  #kill() {
    this.#worker?.terminate();
    this.#worker = null;
    this.#ready = null;
    for (const p of this.#pending.values()) p.reject(new Error("実行環境を止めました"));
    this.#pending.clear();
  }

  #call<T>(message: object, timeoutMs?: number): Promise<T | typeof TIMEOUT> {
    const worker = this.#worker!;
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => resolve(TIMEOUT), timeoutMs);
      this.#pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      worker.postMessage({ ...message, id });
    });
  }

  start() {
    if (this.#status.state === "loading" || this.#status.state === "ready") return;
    void this.#spawn().catch(() => {});
  }

  execute(req: ExecutionRequest): Promise<ExecutionResult> {
    // 依頼は1つずつ順に処理する（時間切れで Worker を作り直すため）
    const run = this.#queue.then(() => this.#execute(req));
    this.#queue = run.catch(() => {});
    return run;
  }

  async #execute(req: ExecutionRequest): Promise<ExecutionResult> {
    const started = performance.now();
    try {
      await this.#spawn();
      const checked = (await this.#call<CheckResult>({ type: "check", files: req.files })) as CheckResult;
      const diagnostics = Array.isArray(checked) ? checked : checked.diagnostics;
      const artifact = Array.isArray(checked) ? undefined : (checked.artifact ?? undefined);
      if (diagnostics.some((d) => d.kind === "ERROR")) return { phase: "compile", ok: false, diagnostics };
      let respawned = false;

      const runs: ProgramRun[] = [];
      let timeouts = 0;
      for (const input of req.inputs) {
        if (timeouts >= MAX_TIMEOUTS) {
          runs.push({ status: "error", error: "時間切れが続いたため、実行していません", stdout: "", truncated: false, runMs: 0 });
          continue;
        }
        await this.#spawn(this.options.recycle, respawned);
        const r = await this.#call<ProgramRun>({ type: "run", files: req.files, entry: req.entry, input, artifact }, req.limitMs + GRACE_MS);
        if (r === TIMEOUT) {
          timeouts++;
          respawned = true;
          this.#kill();
          this.#set({ state: "loading", message: `${this.label} の実行環境を作り直しています…` });
          runs.push({ status: "timeout", error: `${req.limitMs} ms 以内に終わりませんでした`, stdout: "", truncated: false, runMs: req.limitMs });
          continue;
        }
        runs.push(r);
        if (!this.#worker) respawned = true; // 実行環境ごと止まって（fatal）捨てた
        if (this.options.recycle) this.#kill();
      }
      // 時間切れなどで作り直していたら、次に備えて読み込んでおく
      if (!this.#worker) void this.#spawn(this.options.recycle).catch(() => {});
      return { phase: "run", ok: true, diagnostics, runs, totalMs: Math.round(performance.now() - started) };
    } catch (err) {
      return { phase: "internal", ok: false, error: (err as Error).message };
    }
  }
}
