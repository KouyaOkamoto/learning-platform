// Java の実行環境（CheerpJ）との橋渡し。public/runtime/java/index.html を見えない iframe で開き、
// postMessage でコードを渡して結果を受け取る。CheerpJ の読み込みと unsafe-eval の許可はその iframe の中だけ。
// CheerpJ は同じオリジンのメインスレッドで動くので、実行中は画面が止まる。依頼は iframe の側で1つずつ順に処理する。
import type { ExecutionRequest, ExecutionResult, Runtime, RuntimeStatus } from "./runtime";

const FRAME_PATH = "runtime/java/index.html";

type Pending = { resolve: (r: ExecutionResult) => void; reject: (e: Error) => void };

class JavaRuntime implements Runtime {
  #status: RuntimeStatus = { state: "idle", message: "" };
  #listeners = new Set<(s: RuntimeStatus) => void>();
  #frame: HTMLIFrameElement | null = null;
  #ready: Promise<Window> | null = null;
  #pending = new Map<number, Pending>();
  #nextId = 1;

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

  /** iframe を作り、中のページがメッセージを受け取れるようになるまで待つ。 */
  #window(): Promise<Window> {
    if (!this.#ready) {
      this.#ready = new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.src = new URL(FRAME_PATH, document.baseURI).href;
        frame.title = "Java の実行環境";
        frame.tabIndex = -1;
        frame.setAttribute("aria-hidden", "true");
        frame.className = "runtime-frame";
        const onMessage = (e: MessageEvent) => {
          if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
          const m = e.data as { type?: string; state?: RuntimeStatus["state"]; message?: string; id?: number; result?: ExecutionResult; error?: string };
          if (m?.type === "dojo-java-hello") resolve(frame.contentWindow!);
          else if (m?.type === "dojo-java-status" && m.state) this.#set({ state: m.state, message: m.message ?? "" });
          else if (m?.type === "dojo-java-result" && typeof m.id === "number") {
            const p = this.#pending.get(m.id);
            if (!p) return;
            this.#pending.delete(m.id);
            if (m.result) p.resolve(m.result);
            else p.reject(new Error(m.error ?? "実行できませんでした"));
          }
        };
        window.addEventListener("message", onMessage);
        frame.addEventListener("error", () => reject(new Error("Java の実行環境を開けませんでした")));
        document.body.append(frame);
        this.#frame = frame;
      });
      this.#ready.catch((err: Error) => {
        this.#ready = null;
        this.#frame?.remove();
        this.#set({ state: "error", message: err.message });
      });
    }
    return this.#ready;
  }

  start() {
    if (this.#status.state === "loading" || this.#status.state === "ready") return;
    this.#set({ state: "loading", message: "Java の実行環境を準備中…" });
    void this.#window()
      .then((w) => w.postMessage({ type: "dojo-java-start" }, location.origin))
      .catch(() => {});
  }

  async execute(req: ExecutionRequest): Promise<ExecutionResult> {
    this.start();
    const w = await this.#window();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      w.postMessage(
        { type: "dojo-java-run", id, files: req.files, mainClass: req.entry, inputs: req.inputs, limitMs: req.limitMs },
        location.origin,
      );
    });
  }
}

let instance: JavaRuntime | null = null;

export function javaRuntime(): Runtime {
  instance ??= new JavaRuntime();
  return instance;
}
