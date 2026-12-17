// JavaScript の実行環境（Node.js のまねをする Web Worker。languages/javascript/worker.ts）。
// Worker は Vite がビルドし、public/runtime/javascript/index.html（外への通信を許さない CSP）の iframe の中で作る。
import workerUrl from "./javascript/worker?worker&url";
import type { Runtime } from "./runtime";
import { WorkerRuntime } from "./worker-runtime";

let instance: WorkerRuntime | null = null;

export function javascriptRuntime(): Runtime {
  instance ??= new WorkerRuntime("runtime/javascript/index.html", workerUrl, "JavaScript", { recycle: true });
  return instance;
}
