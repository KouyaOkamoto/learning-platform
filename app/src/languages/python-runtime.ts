// Python の実行環境（Pyodide を Web Worker で動かす。public/runtime/python/）。
import type { Runtime } from "./runtime";
import { WorkerRuntime } from "./worker-runtime";

let instance: WorkerRuntime | null = null;

export function pythonRuntime(): Runtime {
  instance ??= new WorkerRuntime("runtime/python/index.html", "runtime/python/worker.js", "Python");
  return instance;
}
