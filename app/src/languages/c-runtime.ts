// C・C++ の実行環境（clang を WebAssembly で動かす Web Worker。languages/c/worker.ts。言語は ?lang= で渡す）。
// Worker は Vite がビルドし、public/runtime/c/index.html（コンパイラの配布元 cdn.jsdelivr.net だけを許す CSP）の
// iframe の中で作る。コンパイラは一度読み込んだら使い回すので、実行のたびには作り直さない。
import workerUrl from "./c/worker?worker&url";
import type { Runtime } from "./runtime";
import { WorkerRuntime } from "./worker-runtime";

let c: WorkerRuntime | null = null;
let cpp: WorkerRuntime | null = null;

export function cRuntime(): Runtime {
  c ??= new WorkerRuntime("runtime/c/index.html", `${workerUrl}?lang=c`, "C");
  return c;
}

export function cppRuntime(): Runtime {
  cpp ??= new WorkerRuntime("runtime/c/index.html", `${workerUrl}?lang=cpp`, "C++");
  return cpp;
}
